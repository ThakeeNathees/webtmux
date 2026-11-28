'use strict';

const { spawnSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { WebSocketServer } = require('ws');
const pty = require('node-pty');

const PORT = Number(process.env.PORT) || 8787;
const HOST = '127.0.0.1';
const TOKEN = crypto.randomBytes(32).toString('hex');
const MAX_BUFFER = 256 * 1024;
const MAX_SESSIONS = 24;
const MAX_GROUPS = 40;

const groups = new Map();
const sessions = new Map();
// shortcut: socket and pane list live in the temp dir, so a reboot drops them.
let socketPath = '';
let statePath = '';

const FILES = {
  '/app.js': [path.join(__dirname, 'public/app.js'), 'text/javascript; charset=utf-8'],
  '/style.css': [path.join(__dirname, 'public/style.css'), 'text/css; charset=utf-8'],
  '/vendor/xterm.js': [path.join(__dirname, 'node_modules/@xterm/xterm/lib/xterm.js'), 'text/javascript; charset=utf-8'],
  '/vendor/xterm.css': [path.join(__dirname, 'node_modules/@xterm/xterm/css/xterm.css'), 'text/css; charset=utf-8'],
  '/vendor/addon-fit.js': [path.join(__dirname, 'node_modules/@xterm/addon-fit/lib/addon-fit.js'), 'text/javascript; charset=utf-8'],
};

function cookieToken(header) {
  if (!header) return '';
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i === -1) continue;
    if (part.slice(0, i).trim() === 'termux') return part.slice(i + 1).trim();
  }
  return '';
}

function sameToken(got, token) {
  const a = Buffer.from(String(got));
  const b = Buffer.from(String(token));
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

function allow(req, port, token) {
  const host = req.headers.host || '';
  if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return false;
  const origin = req.headers.origin || '';
  const localOrigin = origin === `http://127.0.0.1:${port}` || origin === `http://localhost:${port}`;
  if (origin && !localOrigin) return false;
  const pathname = (req.url || '/').split('?')[0];
  const needsCookie = req.method !== 'GET' || pathname.startsWith('/api') || pathname.startsWith('/ws');
  if (!needsCookie) return true;
  if (!sameToken(cookieToken(req.headers.cookie), token)) return false;
  // Chrome omits Origin on same-site GET. POST and websockets always send it.
  const needsOrigin = req.method !== 'GET' || pathname.startsWith('/ws');
  if (needsOrigin && !localOrigin) return false;
  return true;
}

function pushChunk(session, buf, max) {
  session.chunks.push(buf);
  session.bytes += buf.length;
  while (session.bytes > max && session.chunks.length > 1) {
    session.bytes -= session.chunks[0].length;
    session.chunks.shift();
  }
  if (session.chunks.length === 1 && session.chunks[0].length > max) {
    session.chunks[0] = session.chunks[0].subarray(session.chunks[0].length - max);
    session.bytes = session.chunks[0].length;
  }
}

function label(value, fallback) {
  const name = String(value || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 40);
  return name || fallback;
}

function clamp(n, lo, hi) {
  n = Number(n);
  if (!Number.isInteger(n)) return 0;
  if (n < lo || n > hi) return 0;
  return n;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 1024) {
        reject(new Error('too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function send(res, status, body, extra) {
  const headers = {
    'content-type': 'application/json; charset=utf-8',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'no-referrer',
    'cache-control': 'no-store',
    ...extra,
  };
  res.writeHead(status, headers);
  res.end(body ? JSON.stringify(body) : '');
}

function snapshot() {
  return {
    groups: [...groups.values()],
    sessions: [...sessions.values()].map((s) => ({ id: s.id, groupId: s.groupId, name: s.name })),
  };
}

function runtimePaths(port) {
  const uid = typeof process.getuid === 'function' ? process.getuid() : 'user';
  const tag = `${uid}-${port}`;
  return {
    socket: path.join(os.tmpdir(), `web-termux-${tag}.sock`),
    state: path.join(os.tmpdir(), `web-termux-${tag}.json`),
  };
}

function validId(id) {
  return typeof id === 'string' && /^[a-f0-9]{16}$/.test(id);
}

function tmuxEnv() {
  const env = { ...process.env };
  delete env.TMUX;
  delete env.TMUX_PANE;
  return env;
}

function runTmux(args) {
  const r = spawnSync('tmux', ['-S', socketPath, ...args], { encoding: 'utf8', timeout: 5000, env: tmuxEnv() });
  if (r.error) {
    const err = new Error(r.error.code === 'ENOENT' ? 'tmux not installed' : r.error.message);
    err.code = r.error.code;
    throw err;
  }
  if (r.status !== 0) throw new Error((r.stderr || 'tmux failed').trim().slice(0, 200));
  return r.stdout;
}

function listIds() {
  const r = spawnSync('tmux', ['-S', socketPath, 'list-sessions', '-F', '#{session_name}'], {
    encoding: 'utf8',
    timeout: 3000,
    env: tmuxEnv(),
  });
  if (r.error) throw r.error;
  if (r.status === 0) return new Set(r.stdout.split('\n').map((s) => s.trim()).filter(Boolean));
  const err = r.stderr || '';
  if (/error connecting/i.test(err)) {
    try { fs.unlinkSync(socketPath); } catch (_) { /* already gone */ }
    return new Set();
  }
  if (/no server running|no sessions/i.test(err)) return new Set();
  throw new Error(err.trim().slice(0, 200) || 'tmux list failed');
}

function save() {
  const data = JSON.stringify({
    groups: [...groups.values()],
    sessions: [...sessions.values()].map(({ id, groupId, name }) => ({ id, groupId, name })),
  });
  const tmp = `${statePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, statePath);
}

function load() {
  let data = { groups: [], sessions: [] };
  try { data = JSON.parse(fs.readFileSync(statePath, 'utf8')); } catch (_) { /* first run */ }
  let live = null;
  try {
    live = listIds();
  } catch (err) {
    const missing = err.code === 'ENOENT';
    process.stderr.write(missing ? 'web-termux: tmux not installed\n' : `web-termux: tmux: ${err.message}\n`);
  }
  const keep = new Set();
  for (const g of Array.isArray(data.groups) ? data.groups : []) {
    if (!g || !validId(g.id)) continue;
    groups.set(g.id, { id: g.id, name: label(g.name, 'group') });
  }
  for (const s of Array.isArray(data.sessions) ? data.sessions : []) {
    if (!s || !validId(s.id) || !groups.has(s.groupId)) continue;
    if (live && !live.has(s.id)) continue;
    sessions.set(s.id, {
      id: s.id, groupId: s.groupId, name: label(s.name, 'shell'), clients: new Set(), pty: null, dead: false,
    });
    keep.add(s.id);
  }
  if (!live) return;
  for (const id of live) {
    if (!keep.has(id)) {
      try { runTmux(['kill-session', '-t', id]); } catch (_) { /* already gone */ }
    }
  }
  save();
}

function detach(session) {
  const child = session.pty;
  if (!child) return;
  child.detaching = true;
  session.pty = null;
  try { child.kill(); } catch (_) { /* already gone */ }
}

function endSession(session) {
  if (session.dead) return;
  session.dead = true;
  const msg = JSON.stringify({ t: 'exit', code: 0 });
  for (const ws of session.clients) {
    if (ws.readyState === 1) ws.send(msg);
    ws.close();
  }
  session.clients.clear();
  detach(session);
  sessions.delete(session.id);
  save();
}

function killSession(session) {
  if (session.dead) return;
  session.dead = true;
  try { runTmux(['kill-session', '-t', session.id]); } catch (_) { /* already gone */ }
  for (const ws of session.clients) ws.close();
  session.clients.clear();
  detach(session);
  sessions.delete(session.id);
  save();
}

function spawnSession(groupId, name) {
  const id = crypto.randomBytes(8).toString('hex');
  const shell = process.env.SHELL || '/bin/bash';
  runTmux(['new-session', '-d', '-s', id, '-c', os.homedir(), shell]);
  try { runTmux(['set-option', '-t', id, 'history-limit', '2000']); } catch (_) { /* default is enough */ }
  const session = { id, groupId, name, clients: new Set(), pty: null, dead: false };
  sessions.set(id, session);
  save();
  return session;
}

function capture(id) {
  // shortcut: last 256KB of tmux scrollback, one viewer, no pty backpressure.
  const r = spawnSync('tmux', ['-S', socketPath, 'capture-pane', '-e', '-p', '-t', id, '-S', '-400'], {
    timeout: 3000,
    maxBuffer: MAX_BUFFER * 2,
    env: tmuxEnv(),
  });
  if (r.status !== 0 || !r.stdout || !r.stdout.length) return null;
  const out = r.stdout.length > MAX_BUFFER ? r.stdout.subarray(r.stdout.length - MAX_BUFFER) : r.stdout;
  return Buffer.from(out);
}

function bindClient(session, ws) {
  for (const old of session.clients) old.close();
  session.clients.clear();
  detach(session);
  session.clients.add(ws);
  const snap = capture(session.id);
  if (snap) ws.send(snap);
  const child = pty.spawn('tmux', ['-S', socketPath, 'attach', '-t', session.id], {
    name: 'xterm-256color',
    cols: 80,
    rows: 24,
    cwd: os.homedir(),
    env: tmuxEnv(),
  });
  session.pty = child;
  child.onData((data) => {
    if (session.dead) return;
    const buf = Buffer.from(data);
    for (const client of session.clients) {
      if (client.readyState === 1) client.send(buf);
    }
  });
  child.onExit(() => {
    if (session.pty === child) session.pty = null;
    if (session.dead || child.detaching) return;
    endSession(session);
  });
  ws.on('message', (data, isBinary) => {
    if (session.dead) return;
    try {
      if (isBinary) {
        if (session.pty) session.pty.write(Buffer.from(data).toString('utf8'));
        return;
      }
      const msg = JSON.parse(data.toString('utf8'));
      if (msg.t !== 'resize') return;
      const cols = clamp(msg.cols, 2, 500);
      const rows = clamp(msg.rows, 1, 200);
      if (cols && rows && session.pty) session.pty.resize(cols, rows);
    } catch (_) { /* ignore bad frames; do not log them */ }
  });
  ws.on('close', () => {
    session.clients.delete(ws);
    if (!session.dead && session.clients.size === 0) detach(session);
  });
}

function start(port) {
  const paths = runtimePaths(port);
  socketPath = paths.socket;
  statePath = paths.state;
  load();
  const timer = setInterval(() => {
    let live;
    try { live = listIds(); } catch (_) { return; }
    for (const session of [...sessions.values()]) {
      if (!live.has(session.id)) endSession(session);
    }
  }, 2000);
  timer.unref();
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  const server = http.createServer(async (req, res) => {
    if (!allow(req, port, TOKEN)) return send(res, 403, { error: 'forbidden' });
    const pathname = (req.url || '/').split('?')[0];
    try {
      if (req.method === 'GET' && pathname === '/') {
        const html = fs.readFileSync(path.join(__dirname, 'public/index.html'));
        res.writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'set-cookie': `termux=${TOKEN}; HttpOnly; SameSite=Strict; Path=/`,
          'x-content-type-options': 'nosniff',
          'x-frame-options': 'DENY',
          'referrer-policy': 'no-referrer',
          'cache-control': 'no-store',
        });
        res.end(html);
        return;
      }
      if (req.method === 'GET' && FILES[pathname]) {
        const [file, type] = FILES[pathname];
        res.writeHead(200, {
          'content-type': type,
          'x-content-type-options': 'nosniff',
          'x-frame-options': 'DENY',
          'cache-control': 'no-store',
        });
        fs.createReadStream(file).pipe(res);
        return;
      }
      if (req.method === 'GET' && pathname === '/api/state') return send(res, 200, snapshot());
      if (req.method === 'POST' && pathname === '/api/groups') {
        if (groups.size >= MAX_GROUPS) return send(res, 400, { error: 'too many groups' });
        const body = await readBody(req);
        const group = { id: crypto.randomBytes(8).toString('hex'), name: label(body.name, 'group') };
        groups.set(group.id, group);
        save();
        return send(res, 201, group);
      }
      if (req.method === 'DELETE' && pathname.startsWith('/api/groups/')) {
        const id = pathname.slice('/api/groups/'.length);
        if (!groups.has(id)) return send(res, 404, { error: 'missing' });
        for (const session of [...sessions.values()]) {
          if (session.groupId === id) killSession(session);
        }
        groups.delete(id);
        save();
        return send(res, 204);
      }
      if (req.method === 'POST' && pathname === '/api/sessions') {
        if (sessions.size >= MAX_SESSIONS) return send(res, 400, { error: 'too many terminals' });
        const body = await readBody(req);
        if (!groups.has(body.groupId)) return send(res, 400, { error: 'unknown group' });
        let session;
        try {
          session = spawnSession(body.groupId, label(body.name, 'shell'));
        } catch (err) {
          return send(res, 500, { error: err.message || 'tmux failed' });
        }
        return send(res, 201, { id: session.id, groupId: session.groupId, name: session.name });
      }
      if (req.method === 'DELETE' && pathname.startsWith('/api/sessions/')) {
        const id = pathname.slice('/api/sessions/'.length);
        const session = sessions.get(id);
        if (!session) return send(res, 404, { error: 'missing' });
        killSession(session);
        return send(res, 204);
      }
      send(res, 404, { error: 'not found' });
    } catch (_) {
      if (!res.headersSent) send(res, 400, { error: 'bad request' });
    }
  });

  server.on('upgrade', (req, socket, head) => {
    if (!allow(req, port, TOKEN)) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    const id = new URL(req.url, `http://${HOST}`).searchParams.get('id');
    const session = sessions.get(id);
    if (!session) {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => bindClient(session, ws));
  });

  return new Promise((resolve) => {
    server.listen(port, HOST, () => resolve(server));
  });
}

module.exports = { allow, pushChunk, cookieToken, sameToken, MAX_BUFFER, runtimePaths };

if (require.main === module) {
  const stop = () => {
    for (const session of sessions.values()) detach(session);
    process.exit(0);
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  start(PORT).then(() => {
    console.log(`web-termux http://${HOST}:${PORT}`);
  });
}
