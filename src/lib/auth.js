'use strict';

// Password login for devices on the network. This machine (loopback) never needs it.
// The password is stored as a salted scrypt hash in auth.json, apart from settings.json,
// which the API hands to the browser.

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { promisify } = require('util');

const scrypt = promisify(crypto.scrypt);
const MIN_LENGTH = 12;
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_BODY = 4 * 1024;
const MAX_TRIES = 10;
const WINDOW_MS = 60 * 1000;

const tries = new Map(); // address -> { count, since }
const sessions = new Map(); // another device's cookie -> { hash, expires }. Gone after a restart.

function authPath(env = process.env) {
  const dir = env.WEB_TMUX_CONFIG_DIR
    || path.join(env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'web-tmux');
  return path.join(dir, 'auth.json');
}

function readAuth() {
  try {
    const { salt, hash } = JSON.parse(fs.readFileSync(authPath(), 'utf8'));
    if (typeof salt === 'string' && typeof hash === 'string' && hash.length === 128) return { salt, hash };
  } catch (_) { /* missing or unreadable: no password */ }
  return null;
}

const hasPassword = () => readAuth() !== null;

async function setPassword(password) {
  if (password.length < MIN_LENGTH) throw new Error(`password must be at least ${MIN_LENGTH} characters`);
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = (await scrypt(password, salt, 64)).toString('hex');
  const file = authPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify({ salt, hash })}\n`, { mode: 0o600 });
  fs.chmodSync(file, 0o600); // the mode above applies only to a new file
  return file;
}

// Resolves to the stored hash the password matched, which createSession ties the login to.
async function checkPassword(password) {
  const auth = readAuth();
  if (!auth) return false;
  const got = await scrypt(password, auth.salt, 64);
  return crypto.timingSafeEqual(got, Buffer.from(auth.hash, 'hex')) && auth.hash;
}

function createSession(hash, now = Date.now()) {
  const id = crypto.randomBytes(32).toString('hex');
  sessions.set(id, { hash, expires: now + SESSION_MS });
  return id;
}

// A login ends when it expires or the password changes, even if another process changed it.
function validSession(id, now = Date.now()) {
  const session = sessions.get(id);
  if (!session) return false;
  if (now < session.expires && readAuth()?.hash === session.hash) return true;
  sessions.delete(id);
  return false;
}

const revokeSessions = () => sessions.clear();

// Counts the attempt before the password is checked, so parallel guesses can't slip past the limit.
function takeTry(address, now = Date.now()) {
  let t = tries.get(address);
  if (!t || now - t.since > WINDOW_MS) {
    t = { count: 0, since: now };
    tries.set(address, t);
  }
  t.count += 1;
  return t.count <= MAX_TRIES;
}

function page(res, status, message = '') {
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self'; frame-ancestors 'none'",
  });
  res.end(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>webtmux</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<style>
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; font-family: system-ui, sans-serif; background: #111; color: #eee; }
  form { display: grid; gap: 12px; width: min(320px, calc(100vw - 32px)); }
  h1 { margin: 0; font-size: 20px; }
  input, button { font-size: 16px; padding: 10px 12px; border-radius: 8px; border: 1px solid #444; }
  input { background: #1c1c1c; color: inherit; }
  button { background: #eee; color: #111; }
  p { margin: 0; color: #f87171; }
</style>
</head>
<body>
<form method="post" action="/login">
  <h1>webtmux</h1>
  <input type="password" name="password" placeholder="Password" autocomplete="current-password" required autofocus>
  <button type="submit">Log in</button>
  ${message ? `<p>${message}</p>` : ''}
</form>
</body>
</html>`);
}

function readForm(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size <= MAX_BODY) chunks.push(c);
    });
    req.on('end', () => {
      if (size > MAX_BODY) reject(new Error('too large'));
      else resolve(new URLSearchParams(Buffer.concat(chunks).toString('utf8')));
    });
    req.on('error', reject);
  });
}

// Handles a request from another device that has no valid cookie yet, plus the login form itself.
// `authorised` is the access check's answer; false from here means the server should carry on.
async function handleRemote(req, res, authorised) {
  const pathname = (req.url || '/').split('?')[0];
  if (pathname === '/login') {
    if (req.method !== 'POST') {
      page(res, 200);
      return true;
    }
    const origin = req.headers.origin;
    if (origin && origin !== `http://${req.headers.host}`) {
      page(res, 403, 'Log in from this page.');
      return true;
    }
    const address = req.socket.remoteAddress;
    if (!takeTry(address)) {
      page(res, 429, 'Too many attempts. Wait a minute.');
      return true;
    }
    let ok = false; // the matched hash after a right password
    try { ok = await checkPassword((await readForm(req)).get('password') || ''); } catch (_) { /* refused */ }
    if (!ok) {
      page(res, 401, 'Wrong password.');
      return true;
    }
    tries.delete(address);
    res.writeHead(303, {
      location: '/',
      'set-cookie': `termux=${createSession(ok)}; HttpOnly; SameSite=Strict; Path=/`,
      'cache-control': 'no-store',
    });
    res.end();
    return true;
  }
  if (authorised) return false;
  if (req.method === 'GET' && pathname === '/') {
    res.writeHead(303, { location: '/login', 'cache-control': 'no-store' });
    res.end();
  } else {
    res.writeHead(401, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify({ error: 'login required' }));
  }
  return true;
}

module.exports = {
  authPath, hasPassword, setPassword, checkPassword, createSession, validSession, revokeSessions,
  takeTry, handleRemote, MIN_LENGTH, MAX_TRIES, SESSION_MS,
};
