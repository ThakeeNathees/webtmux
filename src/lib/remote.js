'use strict';

// The dashboard's switch for access from other devices. Off means webtmux listens on this machine
// only, everyone who was logged in is logged out, and Tailscale is disconnected. It stays off
// across restarts. Kept apart from settings.json, so the settings API can never turn it back on.

const fs = require('fs');
const path = require('path');
const auth = require('./auth');
const tailscale = require('./tailscale');

const LOCAL_HOST = '127.0.0.1';
const REPLY_MS = 300; // lets the answer reach another device before its connection is cut

let server = { host: LOCAL_HOST, apply: () => {} };
let queue = Promise.resolve();

const filePath = () => path.join(path.dirname(auth.authPath()), 'remote.json');

function isAllowed() {
  try {
    return JSON.parse(fs.readFileSync(filePath(), 'utf8')).allowed === true;
  } catch (err) {
    return err.code === 'ENOENT'; // never switched; a file that can't be read counts as off
  }
}

function save(allowed) {
  const file = filePath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify({ allowed })}\n`, { mode: 0o600 });
}

// server.js gives the configured listen address and the function that moves the listener.
function configure(next) {
  server = next;
}

const listenAddress = (host) => (isAllowed() ? host : LOCAL_HOST);

// exposed: other devices on a network can reach webtmux right now.
// beyondTailnet: WEB_TMUX_ALLOW opens it to more than the tailnet.
function info() {
  const allowed = isAllowed();
  const exposed = allowed && server.host !== LOCAL_HOST;
  return { allowed, exposed, beyondTailnet: exposed && Boolean(process.env.WEB_TMUX_ALLOW) };
}

// One change at a time, so a slow "on" can never finish after a later "off" and reopen access.
function serial(job) {
  const result = queue.then(job);
  queue = result.catch(() => {});
  return result;
}

async function turnOff() {
  server.apply(LOCAL_HOST, { logout: true }); // first, so nothing below can leave access open
  let unsaved = '';
  try {
    save(false);
  } catch (err) {
    unsaved = `Access is closed, but that could not be saved (${err.code}), so a restart reopens it.`;
  }
  const failed = await tailscale.setConnected(false);
  const error = [unsaved, failed].filter(Boolean).join(' ');
  const now = unsaved ? { allowed: false, exposed: false, beyondTailnet: false } : info();
  return { status: 200, body: { ...now, error: error || undefined } };
}

async function turnOn() {
  const error = await tailscale.setConnected(true);
  if (error) return { status: 200, body: { ...info(), error } };
  save(true);
  server.apply(server.host);
  return { status: 200, body: info() };
}

function setRemote(on, local) {
  if (typeof on !== 'boolean') return { status: 400, body: { error: 'bad request' } };
  if (on) {
    if (!local) return { status: 403, body: { error: 'turn this on from the machine itself' } };
    return serial(turnOn);
  }
  if (local) return serial(turnOff);
  // Another device is cutting its own connection, so it gets its answer first.
  setTimeout(() => {
    serial(turnOff)
      .then((r) => { if (r.body.error) console.error(`webtmux: ${r.body.error}`); })
      .catch((err) => console.error(`webtmux: could not turn off access: ${err.message}`));
  }, REPLY_MS);
  return { status: 202, body: { pending: true } };
}

module.exports = { configure, listenAddress, info, setRemote };
