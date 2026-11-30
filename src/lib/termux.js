'use strict';

const { spawnSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const auth = require('./auth');
const settings = require('./settings');
const usage = require('./usage');
const hooks = require('./hooks');

const MAX_BUFFER = 256 * 1024;
const MAX_SESSIONS = 24;
const MAX_GROUPS = 40;
const MAX_LAYOUT_BYTES = 64 * 1024;
const MAX_DIR = 4096;

// Agent states the hook script may set; anything else reads as idle.
const STATES = new Set(['idle', 'working', 'needs', 'done', 'error']);

// Shells count as "idle" when they are the pane's process and have no other children.
const SHELLS = new Set(['bash', 'zsh', 'fish', 'sh', 'dash', 'ksh', 'mksh', 'tcsh', 'csh', 'nu', 'xonsh', 'elvish']);
// Long-lived helpers that prompts start as children of the shell. They are not "something running".
const IGNORED_CHILDREN = new Set(['gitstatusd', 'gitstatusd-linux-x86_64', 'gitstatusd-linux-aarch64', 'gitstatusd-darwin-arm64', 'gitstatusd-darwin-x86_64']);

// One store for this process. server.js owns it; nothing else should boot a second copy.
const rt = globalThis.__webTmux || (globalThis.__webTmux = {
  groups: new Map(), // insertion order is the sidebar order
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

// Judged by the connecting address, never by the Host header, which the client chooses.
function isLoopback(req) {
  const address = req.socket?.remoteAddress || '';
  return address === '::1' || /^(::ffff:)?127\./.test(address);
}

// Another device must hold its own login cookie (given out only after the password) for
// everything, and any Origin it sends must be the address it connected to.
function allowRemote(req, validLogin) {
  if (!validLogin(cookieToken(req.headers.cookie))) return false;
  const host = req.headers.host || '';
  const origin = req.headers.origin || '';
  if (!host || (origin && origin !== `http://${host}`)) return false;
  const pathname = (req.url || '/').split('?')[0];
  return Boolean(origin) || (req.method === 'GET' && !pathname.startsWith('/ws'));
}

function allow(req, port, token, validLogin = auth.validSession) {
  if (!isLoopback(req)) return allowRemote(req, validLogin);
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

// Where things live. State is durable (XDG state dir); the socket stays short (108-byte limit).
// The legacy paths are where versions before phase 3 kept them, in the temp directory.
function runtimePaths(port, env = process.env) {
  const uid = typeof process.getuid === 'function' ? process.getuid() : 'user';
  const tag = `${uid}-${port}`;
  const stateDir = env.WEB_TMUX_STATE_DIR
    || path.join(env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state'), 'web-tmux');
  return {
    socket: path.join(os.tmpdir(), `web-tmux-${tag}.sock`),
    state: path.join(stateDir, `state-${port}.json`),
    legacySocket: path.join(os.tmpdir(), `web-termux-${tag}.sock`),
    legacyState: path.join(os.tmpdir(), `web-termux-${tag}.json`),
  };
}

function validId(id) {
  return typeof id === 'string' && /^[a-f0-9]{16}$/.test(id);
}

function tmuxEnv() {
  const env = { ...process.env };
  delete env.TMUX;
  delete env.TMUX_PANE;
  delete env.WEB_TMUX_TOKEN;
  delete env.TERMUX_TOKEN;
  delete env.WEB_TMUX_HOST; // listen address, for webtmux only
  delete env.WEB_TMUX_ALLOW;
  delete env.PORT; // listen port; a shell that inherits it sends its own servers to webtmux's port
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

// Lists live panes: session name, pane pid, foreground command, and the agent status the hook
// script sets (@wt_state, @wt_agent, @wt_at). Null-safe for "no server".
function listPanes(socketPath = rt.socketPath) {
  const fmt = '#{session_name}\t#{pane_pid}\t#{pane_current_command}\t#{@wt_state}\t#{@wt_agent}\t#{@wt_at}';
  const r = spawnSync('tmux', ['-S', socketPath, 'list-panes', '-a', '-F', fmt], {
    encoding: 'utf8',
    timeout: 3000,
    env: tmuxEnv(),
  });
  if (r.error) throw r.error;
  if (r.status === 0) {
    const panes = new Map();
    for (const line of r.stdout.split('\n')) {
      const [id, pid, command, state, agent, at] = line.split('\t');
      if (id && !panes.has(id)) {
        panes.set(id, {
          pid: Number(pid), command: command || '', state: STATES.has(state) ? state : 'idle', agent: agent || '', at: Number(at) || 0,
        });
      }
    }
    return panes;
  }
  const err = r.stderr || '';
  if (/error connecting|no server running|no sessions|No such file/i.test(err)) return new Map();
  throw new Error(err.trim().slice(0, 200) || 'tmux list failed');
}

function serverAlive(socketPath) {
  try { return listPanes(socketPath).size > 0; } catch (_) { return false; }
}

function save() {
  const data = JSON.stringify({
    version: 2,
    groups: [...rt.groups.values()].map(({ id, name, dir, layout }) => ({ id, name, dir, layout })),
    sessions: [...rt.sessions.values()].map(({ id, groupId, name }) => ({ id, groupId, name })),
  });
  fs.mkdirSync(path.dirname(rt.statePath), { recursive: true, mode: 0o700 });
  const tmp = `${rt.statePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, data, { mode: 0o600 });
  fs.renameSync(tmp, rt.statePath);
}

// Reads the state file. "missing" is a first run; "bad" means it exists but can't be used,
// in which case nothing may be pruned, because we don't know which sessions it listed.
function readState() {
  let text;
  try {
    text = fs.readFileSync(rt.statePath, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return { status: 'missing', data: { groups: [], sessions: [] } };
    return { status: 'bad', data: { groups: [], sessions: [] } };
  }
  try {
    const data = JSON.parse(text);
    if (!data || typeof data !== 'object') throw new Error('not an object');
    return { status: 'ok', data };
  } catch (_) {
    const aside = `${rt.statePath}.bad-${Date.now()}`;
    try { fs.renameSync(rt.statePath, aside); } catch (_) { /* leave it */ }
    process.stderr.write(`webtmux: state file unreadable, moved to ${aside}\n`);
    return { status: 'bad', data: { groups: [], sessions: [] } };
  }
}

function cleanDir(value) {
  if (typeof value !== 'string' || !value || value.length > MAX_DIR) return null;
  return value;
}

function cleanLayout(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  try {
    return JSON.stringify(value).length <= MAX_LAYOUT_BYTES ? value : null;
  } catch (_) {
    return null;
  }
}

function load() {
  const { status, data } = readState();
  let live = null;
  try {
    live = listPanes();
  } catch (err) {
    const missing = err.code === 'ENOENT';
    process.stderr.write(missing ? 'webtmux: tmux not installed\n' : `webtmux: tmux: ${err.message}\n`);
  }
  const keep = new Set();
  for (const g of Array.isArray(data.groups) ? data.groups : []) {
    if (!g || !validId(g.id)) continue;
    rt.groups.set(g.id, {
      id: g.id, name: label(g.name, 'group'), dir: cleanDir(g.dir), layout: cleanLayout(g.layout),
    });
  }
  const v1 = !data.version;
  for (const s of Array.isArray(data.sessions) ? data.sessions : []) {
    if (!s || !validId(s.id) || !rt.groups.has(s.groupId)) continue;
    if (live && !live.has(s.id)) continue;
    // Before phase 3 every window had a name, "shell" by default. That default now means "use the command".
    let name = label(s.name, '') || null;
    if (v1 && name === 'shell') name = null;
    rt.sessions.set(s.id, newSession(s.id, s.groupId, name, live && live.get(s.id)));
    keep.add(s.id);
  }
  if (!live) return;
  const untracked = [...live.keys()].filter((id) => !keep.has(id));
  if (status === 'ok' || status === 'missing') {
    // The state file is the record of what we own; anything else on our socket is a leftover.
    for (const id of untracked) {
      try { runTmux(['kill-session', '-t', id]); } catch (_) { /* already gone */ }
    }
  } else if (untracked.length) {
    // Unreadable state: keep the sessions and give them a group, so nothing is lost.
    const group = { id: crypto.randomBytes(8).toString('hex'), name: 'Recovered', dir: null, layout: null };
    rt.groups.set(group.id, group);
    for (const id of untracked) {
      if (validId(id)) rt.sessions.set(id, newSession(id, group.id, null, live.get(id)));
    }
  }
  save();
}

function newSession(id, groupId, name, pane) {
  return {
    id, groupId, name, command: pane ? pane.command : '', pid: pane ? pane.pid : 0,
    state: pane ? pane.state : 'idle', agent: pane ? pane.agent : '', stateAt: pane ? pane.at : 0,
    clients: new Set(), pty: null, dead: false,
  };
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

function expandDir(dir) {
  if (dir === '~') return os.homedir();
  if (dir.startsWith('~/')) return path.join(os.homedir(), dir.slice(2));
  return dir;
}

function isDir(dir) {
  try { return fs.statSync(dir).isDirectory(); } catch (_) { return false; }
}

// Start directory order: the group's directory, then the Settings default, then home.
// A missing directory falls through to the next one, and the notice says so.
function startDir(group) {
  const missing = [];
  for (const candidate of [group && group.dir, settings.getSettings().startDir]) {
    if (!candidate) continue;
    const dir = expandDir(candidate);
    if (isDir(dir)) return { dir, notice: missing.length ? `${missing.join(', ')} missing, started in ${candidate}` : '' };
    missing.push(candidate);
  }
  return { dir: os.homedir(), notice: missing.length ? `${missing.join(', ')} missing, started in ~` : '' };
}

function spawnSession(groupId, name) {
  const id = crypto.randomBytes(8).toString('hex');
  const opts = settings.getSettings();
  const shell = opts.shell || process.env.SHELL || '/bin/bash';
  const { dir, notice } = startDir(rt.groups.get(groupId));
  // tmux reads history-limit when a pane is created, so it is set globally in the same call that
  // creates the session (start-server keeps the server up for the whole command sequence).
  runTmux([
    'start-server', ';',
    // A tmux server started before this still has PORT in its global environment.
    'set-environment', '-gu', 'PORT', ';',
    'set-option', '-g', 'history-limit', String(opts.scrollback), ';',
    'new-session', '-d', '-s', id, '-c', dir, shell,
  ]);
  hideStatus(id);
  // Without this, xterm.js turns the wheel into Up/Down keys and the shell walks its history.
  try { runTmux(['set-option', '-t', id, 'mouse', 'on']); } catch (_) { /* wheel stays as arrow keys */ }
  // tmux drops OSC 8 hyperlinks unless told the outer terminal supports them. Fixed index: no duplicates.
  try { runTmux(['set-option', '-s', 'terminal-features[100]', 'xterm-256color:hyperlinks']); } catch (_) { /* plain URLs still work */ }
  let pane;
  try { pane = listPanes().get(id); } catch (_) { /* filled in by the poll */ }
  const session = newSession(id, groupId, name, pane);
  rt.sessions.set(id, session);
  save();
  return { session, notice };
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

function sessionView(s) {
  return {
    id: s.id, groupId: s.groupId, name: s.name, command: s.command,
    title: s.name || s.command || 'shell',
    status: { state: s.state || 'idle', agent: s.agent || null, at: s.stateAt || null },
  };
}

// Sets a window's agent state from the server side (interrupt fallback, or the owner seeing Done).
function setState(id, state) {
  const session = rt.sessions.get(id);
  if (!session || !STATES.has(state)) return false;
  try { runTmux(['set-option', '-p', '-t', id, '@wt_state', state]); } catch (_) { return false; }
  session.state = state;
  return true;
}

// The window was seen: Done and Error go back to Idle. Needs-you and Working are left alone.
function ackSession(id) {
  const session = rt.sessions.get(id);
  if (!session) return { status: 404, body: { error: 'missing' } };
  if (session.state === 'done' || session.state === 'error') setState(id, 'idle');
  return { status: 200, body: sessionView(session) };
}

// Claude sends no hook on Esc or Ctrl+C; when one is typed into a working window, show Idle. The
// next hook event corrects it if the agent is still running.
function noteInput(session, text) {
  if (session.state !== 'working') return;
  if (text === '\x1b' || text.includes('\x03')) setState(session.id, 'idle');
}

// Last hook event time per agent, across windows, for the hook cards.
function lastHookEvents() {
  const out = {};
  for (const s of rt.sessions.values()) {
    if (s.agent && s.stateAt && (!out[s.agent] || s.stateAt > out[s.agent])) out[s.agent] = s.stateAt;
  }
  return out;
}

function groupView(g) {
  return { id: g.id, name: g.name, dir: g.dir, layout: g.layout };
}

function snapshot() {
  return {
    groups: [...rt.groups.values()].map(groupView),
    sessions: [...rt.sessions.values()].map(sessionView),
  };
}

function freeName(base) {
  const used = new Set([...rt.groups.values()].map((g) => g.name));
  if (!used.has(base)) return base;
  let i = 2;
  while (used.has(`${base} ${i}`)) i += 1;
  return `${base} ${i}`;
}

// Checks a directory given by the client: absolute or ~-relative, and it must exist now.
function checkDir(value) {
  if (value === null || value === '') return { dir: null };
  if (typeof value !== 'string' || value.length > MAX_DIR || /[\u0000-\u001f]/.test(value)) return { error: 'bad directory' };
  if (!path.isAbsolute(value) && value !== '~' && !value.startsWith('~/')) return { error: 'directory must be absolute' };
  if (!isDir(expandDir(value))) return { error: 'directory not found' };
  return { dir: value };
}

// A new group starts with one terminal unless the caller says otherwise.
function createGroup(name, opts = {}) {
  if (rt.groups.size >= MAX_GROUPS) return { status: 400, body: { error: 'too many groups' } };
  let dir = null;
  if (opts.dir !== undefined) {
    const checked = checkDir(opts.dir);
    if (checked.error) return { status: 400, body: { error: checked.error } };
    dir = checked.dir;
  }
  const group = {
    id: crypto.randomBytes(8).toString('hex'), name: label(name, '') || freeName('group'), dir, layout: null,
  };
  rt.groups.set(group.id, group);
  save();
  const body = groupView(group);
  if (opts.terminal !== false) {
    const made = createSession(group.id);
    if (made.status === 201) body.session = made.body;
    else body.error = made.body.error;
  }
  return { status: 201, body };
}

function updateGroup(id, patch) {
  const group = rt.groups.get(id);
  if (!group) return { status: 404, body: { error: 'missing' } };
  if (!patch || typeof patch !== 'object') return { status: 400, body: { error: 'bad request' } };
  if (patch.name !== undefined) {
    const name = label(patch.name, '');
    if (!name) return { status: 400, body: { error: 'name required' } };
    group.name = name;
  }
  if (patch.dir !== undefined) {
    const checked = checkDir(patch.dir);
    if (checked.error) return { status: 400, body: { error: checked.error } };
    group.dir = checked.dir;
  }
  save();
  return { status: 200, body: groupView(group) };
}

function setLayout(id, layout) {
  const group = rt.groups.get(id);
  if (!group) return { status: 404, body: { error: 'missing' } };
  if (layout === null) {
    group.layout = null;
  } else {
    const clean = cleanLayout(layout);
    if (!clean) return { status: 400, body: { error: 'bad layout' } };
    group.layout = clean;
  }
  save();
  return { status: 204 };
}

function setGroupOrder(ids) {
  if (!Array.isArray(ids) || ids.length !== rt.groups.size || new Set(ids).size !== ids.length
    || !ids.every((id) => rt.groups.has(id))) {
    return { status: 400, body: { error: 'order must list every group once' } };
  }
  const ordered = ids.map((id) => rt.groups.get(id));
  rt.groups.clear();
  for (const g of ordered) rt.groups.set(g.id, g);
  save();
  return { status: 204 };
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
    const { session, notice } = spawnSession(groupId, label(name, '') || null);
    const body = sessionView(session);
    if (notice) body.notice = notice;
    return { status: 201, body };
  } catch (err) {
    return { status: 500, body: { error: err.message || 'tmux failed' } };
  }
}

function updateSession(id, patch) {
  const session = rt.sessions.get(id);
  if (!session) return { status: 404, body: { error: 'missing' } };
  if (!patch || typeof patch !== 'object' || patch.name === undefined) return { status: 400, body: { error: 'bad request' } };
  // An empty name goes back to the running command as the title.
  session.name = label(patch.name, '') || null;
  save();
  return { status: 200, body: sessionView(session) };
}

function deleteSession(id) {
  const session = rt.sessions.get(id);
  if (!session) return { status: 404, body: { error: 'missing' } };
  killSession(session);
  return { status: 204 };
}

// --- Running check -------------------------------------------------------------------------

// One reading of every process: pid → { ppid, stat, command }. `ps -A` works on Linux and macOS.
function processTable() {
  const r = spawnSync('ps', ['-A', '-o', 'pid=,ppid=,stat=,comm='], { encoding: 'utf8', timeout: 3000 });
  const table = new Map();
  if (r.status !== 0 || !r.stdout) return table;
  for (const line of r.stdout.split('\n')) {
    const m = line.trim().match(/^(\d+)\s+(\d+)\s+(\S+)\s+(.+)$/);
    if (m) table.set(Number(m[1]), { ppid: Number(m[2]), stat: m[3], command: path.basename(m[4].trim()) });
  }
  return table;
}

function busyIn(table, panePid) {
  const found = new Map();
  const pane = table.get(panePid);
  if (!pane) return found;
  // The pane's own process is not a shell (the shell exec'd a program, or there never was one).
  if (!SHELLS.has(pane.command.replace(/^-/, ''))) found.set(panePid, pane.command);
  for (const [pid, p] of table) {
    if (p.ppid !== panePid || IGNORED_CHILDREN.has(p.command)) continue;
    found.set(pid, p.stat.startsWith('T') ? `${p.command} (stopped)` : p.command);
  }
  return found;
}

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// What is running in each session: processes seen in two readings 400 ms apart, so a prompt
// helper that lives for a moment doesn't count. Returns { [sessionId]: [{ pid, command }] }.
async function runningIn(sessions) {
  const panes = listPanes();
  const first = processTable();
  await sleep(400);
  const second = processTable();
  const out = {};
  for (const s of sessions) {
    const pane = panes.get(s.id);
    if (!pane) { out[s.id] = []; continue; }
    const a = busyIn(first, pane.pid);
    const b = busyIn(second, pane.pid);
    out[s.id] = [...b].filter(([pid]) => a.has(pid)).map(([pid, command]) => ({ pid, command }));
  }
  return out;
}

async function sessionRunning(id) {
  const session = rt.sessions.get(id);
  if (!session) return { status: 404, body: { error: 'missing' } };
  const running = (await runningIn([session]))[id];
  return { status: 200, body: { id, running, busy: running.length > 0 } };
}

async function groupRunning(id) {
  if (!rt.groups.has(id)) return { status: 404, body: { error: 'missing' } };
  const sessions = [...rt.sessions.values()].filter((s) => s.groupId === id);
  const byId = await runningIn(sessions);
  return {
    status: 200,
    body: {
      id,
      sessions: sessions.map((s) => ({ ...sessionView(s), running: byId[s.id] })),
      busy: sessions.some((s) => byId[s.id].length > 0),
    },
  };
}

// --- Boot ----------------------------------------------------------------------------------

// Picks the socket and state file, migrating from the temp directory without losing sessions:
// a tmux server still running on the old socket keeps being used until it ends (e.g. a reboot).
function choosePaths(port) {
  const paths = runtimePaths(port);
  let socket = paths.socket;
  if (!serverAlive(paths.socket) && serverAlive(paths.legacySocket)) socket = paths.legacySocket;
  // Copy the old state once, before load() reads it; the old file is left in place.
  if (!fs.existsSync(paths.state) && fs.existsSync(paths.legacyState)) {
    fs.mkdirSync(path.dirname(paths.state), { recursive: true, mode: 0o700 });
    fs.copyFileSync(paths.legacyState, paths.state);
    fs.chmodSync(paths.state, 0o600);
  }
  return { socket, state: paths.state };
}

function poll() {
  let live;
  try { live = listPanes(); } catch (_) { return; }
  for (const session of [...rt.sessions.values()]) {
    const pane = live.get(session.id);
    if (!pane) { endSession(session); continue; }
    session.command = pane.command;
    session.pid = pane.pid;
    session.state = pane.state;
    session.agent = pane.agent;
    session.stateAt = pane.at;
  }
}

function boot(port) {
  if (rt.booted) return;
  const paths = choosePaths(port);
  rt.socketPath = paths.socket;
  rt.statePath = paths.state;
  rt.booted = true;
  settings.loadSettings();
  load();
  const updated = hooks.autoUpdate();
  if (updated.length) process.stdout.write(`webtmux: updated hooks for ${updated.join(', ')}\n`);
  const timer = setInterval(poll, 2000);
  timer.unref();
  usage.startUsage(() => ({ panes: listPanes(), sessions: [...rt.sessions.values()] }));
}

function detachAll() {
  for (const session of rt.sessions.values()) detach(session);
}

function sessionAlive(id) {
  const r = spawnSync('tmux', ['-S', rt.socketPath, 'has-session', '-t', `=${id}`], { timeout: 3000, env: tmuxEnv() });
  return r.status === 0;
}

function getSession(id) {
  return rt.sessions.get(id) || null;
}

module.exports = {
  allow, isLoopback, pushChunk, cookieToken, sameToken, clamp, MAX_BUFFER, MAX_LAYOUT_BYTES, runtimePaths,
  tmuxEnv, capture, hideStatus, boot, detachAll, getSession, endSession,
  snapshot, createGroup, updateGroup, setLayout, setGroupOrder, deleteGroup,
  createSession, updateSession, deleteSession, sessionRunning, groupRunning, detach,
  ackSession, noteInput, lastHookEvents, sessionAlive,
  socketPath: () => rt.socketPath,
};
