'use strict';

const { spawnSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const MAX_BUFFER = 256 * 1024;
const MAX_SESSIONS = 24;
const MAX_GROUPS = 40;

// One store for this process. server.js owns it; nothing else should boot a second copy.
const rt = globalThis.__webTermux || (globalThis.__webTermux = {
  groups: new Map(),
  sessions: new Map(),
  socketPath: '',
  statePath: '',
  booted: false,
});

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
  delete env.TERMUX_TOKEN;
  return env;
}

function runTmux(args) {
  const r = spawnSync('tmux', ['-S', rt.socketPath, ...args], { encoding: 'utf8', timeout: 5000, env: tmuxEnv() });
  if (r.error) {
    const err = new Error(r.error.code === 'ENOENT' ? 'tmux not installed' : r.error.message);
    err.code = r.error.code;
    throw err;
  }
  if (r.status !== 0) throw new Error((r.stderr || 'tmux failed').trim().slice(0, 200));
  return r.stdout;
}

function listIds() {
  const r = spawnSync('tmux', ['-S', rt.socketPath, 'list-sessions', '-F', '#{session_name}'], {
    encoding: 'utf8',
    timeout: 3000,
    env: tmuxEnv(),
  });
  if (r.error) throw r.error;
  if (r.status === 0) return new Set(r.stdout.split('\n').map((s) => s.trim()).filter(Boolean));
  const err = r.stderr || '';
  if (/error connecting/i.test(err)) {
    try { fs.unlinkSync(rt.socketPath); } catch (_) { /* already gone */ }
    return new Set();
  }
  if (/no server running|no sessions/i.test(err)) return new Set();
  throw new Error(err.trim().slice(0, 200) || 'tmux list failed');
}

function save() {
  const data = JSON.stringify({
    groups: [...rt.groups.values()],
    sessions: [...rt.sessions.values()].map(({ id, groupId, name }) => ({ id, groupId, name })),
  });
  const tmp = `${rt.statePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, rt.statePath);
}

function load() {
  let data = { groups: [], sessions: [] };
  try { data = JSON.parse(fs.readFileSync(rt.statePath, 'utf8')); } catch (_) { /* first run */ }
  let live = null;
  try {
    live = listIds();
  } catch (err) {
    const missing = err.code === 'ENOENT';
    process.stderr.write(missing ? 'web-tmux: tmux not installed\n' : `web-tmux: tmux: ${err.message}\n`);
  }
  const keep = new Set();
  for (const g of Array.isArray(data.groups) ? data.groups : []) {
    if (!g || !validId(g.id)) continue;
    rt.groups.set(g.id, { id: g.id, name: label(g.name, 'group') });
  }
  for (const s of Array.isArray(data.sessions) ? data.sessions : []) {
    if (!s || !validId(s.id) || !rt.groups.has(s.groupId)) continue;
    if (live && !live.has(s.id)) continue;
    rt.sessions.set(s.id, {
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
  rt.sessions.delete(session.id);
  save();
}

function killSession(session) {
  if (session.dead) return;
  session.dead = true;
  try { runTmux(['kill-session', '-t', session.id]); } catch (_) { /* already gone */ }
  for (const ws of session.clients) ws.close();
  session.clients.clear();
  detach(session);
  rt.sessions.delete(session.id);
  save();
}

function spawnSession(groupId, name) {
  const id = crypto.randomBytes(8).toString('hex');
  const shell = process.env.SHELL || '/bin/bash';
  runTmux(['new-session', '-d', '-s', id, '-c', os.homedir(), shell]);
  try { runTmux(['set-option', '-t', id, 'history-limit', '2000']); } catch (_) { /* default is enough */ }
  hideStatus(id);
  // Without this, xterm.js turns the wheel into Up/Down keys and the shell walks its history.
  try { runTmux(['set-option', '-t', id, 'mouse', 'on']); } catch (_) { /* wheel stays as arrow keys */ }
  // tmux drops OSC 8 hyperlinks unless told the outer terminal supports them. Fixed index: no duplicates.
  try { runTmux(['set-option', '-s', 'terminal-features[100]', 'xterm-256color:hyperlinks']); } catch (_) { /* plain URLs still work */ }
  const session = { id, groupId, name, clients: new Set(), pty: null, dead: false };
  rt.sessions.set(id, session);
  save();
  return session;
}

// The window title bar replaces tmux's status line, so it is turned off per session.
function hideStatus(id) {
  try { runTmux(['set-option', '-t', id, 'status', 'off']); } catch (_) { /* status line stays visible */ }
}

function capture(id) {
  // shortcut: last 256KB of tmux scrollback, one viewer, no pty backpressure.
  const r = spawnSync('tmux', ['-S', rt.socketPath, 'capture-pane', '-e', '-p', '-t', id, '-S', '-400'], {
    timeout: 3000,
    maxBuffer: MAX_BUFFER * 2,
    env: tmuxEnv(),
  });
  if (r.status !== 0 || !r.stdout || !r.stdout.length) return null;
  const out = r.stdout.length > MAX_BUFFER ? r.stdout.subarray(r.stdout.length - MAX_BUFFER) : r.stdout;
  return Buffer.from(out);
}

function snapshot() {
  return {
    groups: [...rt.groups.values()],
    sessions: [...rt.sessions.values()].map((s) => ({ id: s.id, groupId: s.groupId, name: s.name })),
  };
}

function freeName(base) {
  const used = new Set([...rt.groups.values()].map((g) => g.name));
  if (!used.has(base)) return base;
  let i = 2;
  while (used.has(`${base} ${i}`)) i += 1;
  return `${base} ${i}`;
}

function createGroup(name) {
  if (rt.groups.size >= MAX_GROUPS) return { status: 400, body: { error: 'too many groups' } };
  const group = { id: crypto.randomBytes(8).toString('hex'), name: label(name, '') || freeName('group') };
  rt.groups.set(group.id, group);
  save();
  return { status: 201, body: group };
}

function deleteGroup(id) {
  if (!rt.groups.has(id)) return { status: 404, body: { error: 'missing' } };
  for (const session of [...rt.sessions.values()]) {
    if (session.groupId === id) killSession(session);
  }
  rt.groups.delete(id);
  save();
  return { status: 204 };
}

function createSession(groupId, name) {
  if (rt.sessions.size >= MAX_SESSIONS) return { status: 400, body: { error: 'too many terminals' } };
  if (!rt.groups.has(groupId)) return { status: 400, body: { error: 'unknown group' } };
  try {
    const session = spawnSession(groupId, label(name, 'shell'));
    return { status: 201, body: { id: session.id, groupId: session.groupId, name: session.name } };
  } catch (err) {
    return { status: 500, body: { error: err.message || 'tmux failed' } };
  }
}

function deleteSession(id) {
  const session = rt.sessions.get(id);
  if (!session) return { status: 404, body: { error: 'missing' } };
  killSession(session);
  return { status: 204 };
}

function boot(port) {
  if (rt.booted) return;
  const paths = runtimePaths(port);
  rt.socketPath = paths.socket;
  rt.statePath = paths.state;
  rt.booted = true;
  load();
  const timer = setInterval(() => {
    let live;
    try { live = listIds(); } catch (_) { return; }
    for (const session of [...rt.sessions.values()]) {
      if (!live.has(session.id)) endSession(session);
    }
  }, 2000);
  timer.unref();
}

function detachAll() {
  for (const session of rt.sessions.values()) detach(session);
}

function getSession(id) {
  return rt.sessions.get(id) || null;
}

module.exports = {
  allow, pushChunk, cookieToken, sameToken, clamp, MAX_BUFFER, runtimePaths,
  tmuxEnv, capture, hideStatus, boot, detachAll, getSession, endSession,
  snapshot, createGroup, deleteGroup, createSession, deleteSession, detach,
  socketPath: () => rt.socketPath,
};
