'use strict';

const assert = require('assert');
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const { WebSocket } = require('ws');
const { allow, pushChunk, MAX_BUFFER, runtimePaths } = require('../server.js');

const token = 'a'.repeat(64);
const port = 8787;

function req(method, url, headers) {
  return { method, url, headers };
}

assert.equal(allow(req('GET', '/', { host: `127.0.0.1:${port}` }), port, token), true);
assert.equal(allow(req('GET', '/', { host: 'evil.com' }), port, token), false);
assert.equal(allow(req('POST', '/api/groups', {
  host: `127.0.0.1:${port}`,
  origin: 'http://evil.example',
  cookie: `termux=${token}`,
}), port, token), false);
assert.equal(allow(req('POST', '/api/groups', {
  host: `127.0.0.1:${port}`,
  origin: `http://127.0.0.1:${port}`,
}), port, token), false);
assert.equal(allow(req('GET', '/api/state', {
  host: `127.0.0.1:${port}`,
  cookie: `termux=${token}`,
}), port, token), true);
assert.equal(allow(req('GET', '/ws?id=1', {
  host: `localhost:${port}`,
  origin: `http://localhost:${port}`,
  cookie: `termux=${token}`,
}), port, token), true);

const session = { chunks: [], bytes: 0 };
pushChunk(session, Buffer.alloc(200), 150);
assert.equal(session.bytes, 150);
assert.equal(session.chunks.length, 1);
pushChunk(session, Buffer.from('xyz'), 150);
assert.ok(session.bytes <= MAX_BUFFER);
assert.equal(session.chunks.at(-1).toString(), 'xyz');

// Tests never touch the owner's ~/.local/state: state goes to a temp dir for this run.
const os = require('os');
const path = require('path');
process.env.WEB_TMUX_STATE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'web-tmux-test-'));

function tmux(socket, args) {
  return spawnSync('tmux', ['-S', socket, ...args], { encoding: 'utf8', timeout: 3000 });
}

function wipe(serverPort) {
  const paths = runtimePaths(serverPort);
  for (const socket of [paths.socket, paths.legacySocket]) {
    tmux(socket, ['kill-server']);
    fs.rmSync(socket, { force: true });
  }
  fs.rmSync(paths.state, { force: true });
  fs.rmSync(paths.legacyState, { force: true });
  for (const f of fs.readdirSync(path.dirname(paths.state)).filter((n) => n.startsWith(`state-${serverPort}.json.bad-`))) {
    fs.rmSync(path.join(path.dirname(paths.state), f), { force: true });
  }
}

function boot(serverPort) {
  const child = spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, PORT: String(serverPort) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (b) => { log += b; });
  child.stderr.on('data', (b) => { log += b; });
  child.readLog = () => log;
  return child;
}

async function waitReady(child) {
  const deadline = Date.now() + 120000;
  while (!child.readLog().includes('web-tmux http')) {
    if (Date.now() > deadline) throw new Error(child.readLog() || 'server did not start');
    await new Promise((r) => setTimeout(r, 50));
  }
}

function waitExit(child) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null || child.signalCode) return resolve();
    const timer = setTimeout(resolve, 3000);
    child.once('exit', () => { clearTimeout(timer); resolve(); });
  });
}

function shellOut(url, headers, marker) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { headers });
    let buf = '';
    const timer = setTimeout(() => { ws.close(); reject(new Error(`no output: ${JSON.stringify(buf.slice(-400))}`)); }, 6000);
    ws.on('message', (data, isBinary) => {
      if (!isBinary) return;
      buf += data.toString();
      if (buf.includes(marker)) {
        clearTimeout(timer);
        ws.close();
        resolve(buf);
      }
    });
    ws.on('open', () => {
      ws.send(JSON.stringify({ t: 'resize', cols: 80, rows: 24 }));
      ws.send(Buffer.from(`printf ${marker}\r`));
    });
    ws.on('error', reject);
  });
}

function shellExit(url, headers) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { headers });
    const timer = setTimeout(() => { ws.close(); reject(new Error('shell did not exit')); }, 6000);
    ws.on('message', (data, isBinary) => {
      if (isBinary) return;
      const msg = JSON.parse(data.toString());
      if (msg.t === 'exit') {
        clearTimeout(timer);
        resolve();
      }
    });
    ws.on('open', () => {
      ws.send(JSON.stringify({ t: 'resize', cols: 80, rows: 24 }));
      ws.send(Buffer.from('exit\r'));
    });
    ws.on('error', reject);
  });
}

// Opens a session's terminal, logs in a fresh cookie, and gives back request helpers.
async function client(serverPort) {
  const base = `http://127.0.0.1:${serverPort}`;
  const page = await fetch(`${base}/`);
  const cookie = page.headers.get('set-cookie').split(';')[0];
  const headers = { origin: base, cookie, 'content-type': 'application/json' };
  const call = async (method, url, body) => {
    const res = await fetch(`${base}${url}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  const ws = (id) => `ws://127.0.0.1:${serverPort}/ws?id=${id}`;
  return { base, cookie, headers, call, ws, wsHeaders: { origin: base, cookie } };
}

// Sends a command to a shell over the terminal socket and waits for a marker in the output.
function shellRun(url, headers, command, marker) {
  return new Promise((resolve, reject) => {
    const sock = new WebSocket(url, { headers });
    let buf = '';
    const timer = setTimeout(() => { sock.close(); reject(new Error(`no ${marker}: ${JSON.stringify(buf.slice(-400))}`)); }, 6000);
    sock.on('message', (data, isBinary) => {
      if (!isBinary) return;
      buf += data.toString();
      if (buf.includes(marker)) { clearTimeout(timer); sock.close(); resolve(buf); }
    });
    sock.on('open', () => {
      sock.send(JSON.stringify({ t: 'resize', cols: 80, rows: 24 }));
      sock.send(Buffer.from(`${command}\r`));
    });
    sock.on('error', reject);
  });
}

const hex16 = () => require('crypto').randomBytes(8).toString('hex');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function stop(child) {
  if (child && child.exitCode === null && !child.signalCode) child.kill('SIGTERM');
  await waitExit(child);
}

// Phase 3 migration: a server from before phase 3 left its tmux server and state in the temp dir.
async function migrationCheck() {
  const serverPort = 8793;
  wipe(serverPort);
  const paths = runtimePaths(serverPort);
  const g = hex16();
  const sid = hex16();
  assert.equal(tmux(paths.legacySocket, ['new-session', '-d', '-s', sid, 'bash']).status, 0);
  fs.writeFileSync(paths.legacyState, JSON.stringify({ groups: [{ id: g, name: 'legacy' }], sessions: [{ id: sid, groupId: g, name: 'shell' }] }));
  const child = boot(serverPort);
  try {
    await waitReady(child);
    const c = await client(serverPort);
    const state = (await c.call('GET', '/api/state')).body;
    assert.ok(state.groups.some((x) => x.id === g && x.name === 'legacy'), 'legacy group kept');
    const s = state.sessions.find((x) => x.id === sid);
    assert.ok(s, 'legacy session kept');
    assert.equal(s.name, null, 'old default name "shell" becomes unnamed');
    assert.equal(s.title, 'bash');
    assert.match(await shellRun(c.ws(sid), c.wsHeaders, 'echo MIGRATED_$((1+1))', 'MIGRATED_2'), /MIGRATED_2/);
    assert.ok(fs.existsSync(paths.state), 'state copied to the new path');
    assert.ok(fs.existsSync(paths.legacyState), 'legacy state left in place');
    // New sessions join the still-running legacy server until it ends.
    const made = (await c.call('POST', '/api/sessions', { groupId: g })).body;
    assert.ok(tmux(paths.legacySocket, ['has-session', '-t', made.id]).status === 0);
  } finally {
    await stop(child);
    wipe(serverPort);
  }
}

// An unreadable state file must not cost any running session.
async function corruptStateCheck() {
  const serverPort = 8794;
  wipe(serverPort);
  const paths = runtimePaths(serverPort);
  const sid = hex16();
  assert.equal(tmux(paths.socket, ['new-session', '-d', '-s', sid, 'bash']).status, 0);
  fs.mkdirSync(path.dirname(paths.state), { recursive: true });
  fs.writeFileSync(paths.state, '{not json');
  const child = boot(serverPort);
  try {
    await waitReady(child);
    const c = await client(serverPort);
    const state = (await c.call('GET', '/api/state')).body;
    const recovered = state.groups.find((x) => x.name === 'Recovered');
    assert.ok(recovered, 'sessions adopted into a Recovered group');
    assert.ok(state.sessions.some((x) => x.id === sid && x.groupId === recovered.id));
    assert.equal(tmux(paths.socket, ['has-session', '-t', sid]).status, 0, 'session still alive');
    const backups = fs.readdirSync(path.dirname(paths.state)).filter((n) => n.startsWith(`state-${serverPort}.json.bad-`));
    assert.equal(backups.length, 1, 'bad state file kept aside');
  } finally {
    await stop(child);
    wipe(serverPort);
  }
}

async function mainCheck() {
  const serverPort = 8791;
  wipe(serverPort);
  const paths = runtimePaths(serverPort);
  let child = boot(serverPort);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'web-tmux-dir-'));
  try {
    await waitReady(child);
    assert.match(child.readLog(), /127\.0\.0\.1:8791/);
    const c = await client(serverPort);
    const { cookie, headers } = c;

    const blocked = await fetch('http://127.0.0.1:8791/api/groups', {
      method: 'POST',
      headers: { origin: 'http://evil.example', cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'nope' }),
    });
    assert.equal(blocked.status, 403);
    assert.equal(blocked.headers.get('set-cookie'), null);

    const stale = await fetch('http://127.0.0.1:8791/api/groups', {
      method: 'POST',
      headers: { origin: 'http://127.0.0.1:8791', cookie: 'termux=stale', 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'stale', terminal: false }),
    });
    assert.equal(stale.status, 403);
    const refreshed = stale.headers.get('set-cookie').split(';')[0];
    const retried = await fetch('http://127.0.0.1:8791/api/groups', {
      method: 'POST',
      headers: { origin: 'http://127.0.0.1:8791', cookie: refreshed, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'stale', terminal: false }),
    });
    assert.equal(retried.status, 201);

    // Groups: default names, and a new group starts with one terminal unless asked not to.
    const unnamed = await c.call('POST', '/api/groups', {});
    assert.equal(unnamed.status, 201);
    assert.equal(unnamed.body.name, 'group');
    assert.ok(unnamed.body.session && unnamed.body.session.groupId === unnamed.body.id, 'group starts with a terminal');
    const unnamed2 = await c.call('POST', '/api/groups', { terminal: false });
    assert.equal(unnamed2.body.name, 'group 2');
    assert.equal(unnamed2.body.session, undefined);

    const group = (await c.call('POST', '/api/groups', { name: 'task', terminal: false })).body;
    const sessionRes = await c.call('POST', '/api/sessions', { groupId: group.id, name: 'one' });
    assert.equal(sessionRes.status, 201);
    const created = sessionRes.body;
    assert.equal(created.title, 'one');

    const output = await shellOut(c.ws(created.id), c.wsHeaders, 'WEBTERMUX_OK');
    assert.match(output, /WEBTERMUX_OK/);

    const exiting = (await c.call('POST', '/api/sessions', { groupId: group.id, name: 'gone' })).body;
    await shellExit(c.ws(exiting.id), c.wsHeaders);
    const afterExit = (await c.call('GET', '/api/state')).body;
    assert.ok(!afterExit.sessions.some((s) => s.id === exiting.id));

    // Rename: groups need a name; a window with an empty name falls back to its command.
    assert.equal((await c.call('PATCH', `/api/groups/${group.id}`, { name: 'task renamed' })).body.name, 'task renamed');
    assert.equal((await c.call('PATCH', `/api/groups/${group.id}`, { name: '  ' })).status, 400);
    const unnamedWin = (await c.call('PATCH', `/api/sessions/${created.id}`, { name: '' })).body;
    assert.equal(unnamedWin.name, null);
    assert.ok(unnamedWin.command, 'running command is known');
    assert.equal(unnamedWin.title, unnamedWin.command);
    assert.equal((await c.call('PATCH', `/api/sessions/${created.id}`, { name: 'agent' })).body.title, 'agent');

    // Directory: must be absolute and exist; new terminals start there; a missing one falls back.
    assert.equal((await c.call('PATCH', `/api/groups/${group.id}`, { dir: 'relative/path' })).status, 400);
    assert.equal((await c.call('PATCH', `/api/groups/${group.id}`, { dir: '/no/such/dir/web-tmux' })).status, 400);
    assert.equal((await c.call('PATCH', `/api/groups/${group.id}`, { dir: tmpDir })).body.dir, tmpDir);
    const inDir = (await c.call('POST', '/api/sessions', { groupId: group.id })).body;
    const cwd = tmux(paths.socket, ['display', '-p', '-t', inDir.id, '#{pane_current_path}']).stdout.trim();
    assert.equal(fs.realpathSync(cwd), fs.realpathSync(tmpDir));
    const doomed = fs.mkdtempSync(path.join(os.tmpdir(), 'web-tmux-gone-'));
    const other = (await c.call('POST', '/api/groups', { name: 'moving', dir: doomed, terminal: false })).body;
    fs.rmdirSync(doomed);
    const fallback = (await c.call('POST', '/api/sessions', { groupId: other.id })).body;
    assert.match(fallback.notice, /missing/);
    const home = tmux(paths.socket, ['display', '-p', '-t', fallback.id, '#{pane_current_path}']).stdout.trim();
    assert.equal(fs.realpathSync(home), fs.realpathSync(os.homedir()));

    // Running check: an idle shell is not busy; a background job is.
    const idle = (await c.call('GET', `/api/sessions/${inDir.id}/running`)).body;
    assert.equal(idle.busy, false, `idle shell reported busy: ${JSON.stringify(idle)}`);
    // The marker is computed by the shell, so it can't match the echoed command line.
    await shellRun(c.ws(inDir.id), c.wsHeaders, 'sleep 100 & echo BG_$((40+2))', 'BG_42');
    await wait(300);
    const busy = (await c.call('GET', `/api/sessions/${inDir.id}/running`)).body;
    assert.equal(busy.busy, true);
    assert.ok(busy.running.some((p) => p.command === 'sleep'));
    const groupBusy = (await c.call('GET', `/api/groups/${group.id}/running`)).body;
    assert.equal(groupBusy.busy, true);
    assert.ok(groupBusy.sessions.find((s) => s.id === inDir.id).running.length > 0);

    // Layout: stored per group, capped in size.
    const layout = { grid: { root: { type: 'leaf', data: { views: [created.id] } } }, panels: {} };
    assert.equal((await c.call('PUT', `/api/groups/${group.id}/layout`, { layout })).status, 204);
    assert.equal((await c.call('PUT', `/api/groups/${group.id}/layout`, { layout: 'nope' })).status, 400);
    assert.equal((await c.call('PUT', `/api/groups/${group.id}/layout`, { layout: { big: 'x'.repeat(70 * 1024) } })).status, 413);

    // Order: must list every group exactly once.
    const before = (await c.call('GET', '/api/state')).body.groups.map((g) => g.id);
    const reversed = [...before].reverse();
    assert.equal((await c.call('PUT', '/api/groups/order', { ids: before.slice(1) })).status, 400);
    assert.equal((await c.call('PUT', '/api/groups/order', { ids: reversed })).status, 204);
    assert.deepEqual((await c.call('GET', '/api/state')).body.groups.map((g) => g.id), reversed);

    // Takeover: a second viewer takes the session; the first is told before it closes.
    const first = new WebSocket(c.ws(created.id), { headers: c.wsHeaders });
    await new Promise((resolve, reject) => { first.on('open', resolve); first.on('error', reject); });
    const told = new Promise((resolve) => {
      let taken = false;
      first.on('message', (data, isBinary) => { if (!isBinary && JSON.parse(data.toString()).t === 'taken') taken = true; });
      first.on('close', (code) => resolve({ taken, code }));
    });
    const second = new WebSocket(c.ws(created.id), { headers: c.wsHeaders });
    const result = await told;
    second.close();
    assert.deepEqual(result, { taken: true, code: 4001 });

    // Restart: everything above survives, and sessions stay alive.
    child.kill('SIGTERM');
    await waitExit(child);
    assert.equal(child.exitCode, 0);
    assert.ok(tmux(paths.socket, ['list-sessions', '-F', '#{session_name}']).stdout.split('\n').includes(created.id));

    child = boot(serverPort);
    await waitReady(child);
    const c2 = await client(serverPort);
    const state = (await c2.call('GET', '/api/state')).body;
    const g2 = state.groups.find((g) => g.id === group.id);
    assert.equal(g2.name, 'task renamed');
    assert.equal(g2.dir, tmpDir);
    assert.deepEqual(g2.layout, layout);
    assert.deepEqual(state.groups.map((g) => g.id), reversed);
    assert.ok(state.sessions.some((s) => s.id === created.id && s.name === 'agent' && s.groupId === group.id));
    const again = await shellOut(c2.ws(created.id), c2.wsHeaders, 'WEBTERMUX_STILL');
    assert.match(again, /WEBTERMUX_STILL/);

    assert.equal((await c2.call('DELETE', `/api/sessions/${created.id}`)).status, 204);
    const gone = tmux(paths.socket, ['list-sessions', '-F', '#{session_name}']);
    assert.ok(!`${gone.stdout || ''}`.includes(created.id));
    assert.equal(headers.cookie, cookie);
  } finally {
    await stop(child);
    wipe(serverPort);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

(async () => {
  try {
    await migrationCheck();
    await corruptStateCheck();
    await mainCheck();
    console.log('ok');
  } finally {
    fs.rmSync(process.env.WEB_TMUX_STATE_DIR, { recursive: true, force: true });
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
