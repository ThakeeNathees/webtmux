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

function wipe(serverPort) {
  const paths = runtimePaths(serverPort);
  spawnSync('tmux', ['-S', paths.socket, 'kill-server'], { timeout: 3000 });
  fs.rmSync(paths.state, { force: true });
  fs.rmSync(paths.socket, { force: true });
}

function boot(serverPort) {
  const child = spawn(process.execPath, ['server.js'], {
    cwd: require('path').join(__dirname, '..'),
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
  while (!child.readLog().includes('web-termux')) {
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

(async () => {
  const serverPort = 8791;
  wipe(serverPort);
  let child = boot(serverPort);
  try {
    await waitReady(child);
    assert.match(child.readLog(), /127\.0\.0\.1:8791/);

    const page = await fetch('http://127.0.0.1:8791/');
    const cookie = page.headers.get('set-cookie').split(';')[0];
    const headers = { origin: 'http://127.0.0.1:8791', cookie, 'content-type': 'application/json' };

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
      body: JSON.stringify({ name: 'stale' }),
    });
    assert.equal(stale.status, 403);
    const refreshed = stale.headers.get('set-cookie').split(';')[0];
    const retried = await fetch('http://127.0.0.1:8791/api/groups', {
      method: 'POST',
      headers: { origin: 'http://127.0.0.1:8791', cookie: refreshed, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'stale' }),
    });
    assert.equal(retried.status, 201);

    const unnamedRes = await fetch('http://127.0.0.1:8791/api/groups', {
      method: 'POST', headers, body: '{}',
    });
    assert.equal(unnamedRes.status, 201);
    const unnamed = await unnamedRes.json();
    assert.equal(unnamed.name, 'group');
    const unnamed2 = await (await fetch('http://127.0.0.1:8791/api/groups', {
      method: 'POST', headers, body: '{}',
    })).json();
    assert.equal(unnamed2.name, 'group 2');

    const groupRes = await fetch('http://127.0.0.1:8791/api/groups', {
      method: 'POST', headers, body: JSON.stringify({ name: 'task' }),
    });
    const group = await groupRes.json();
    const sessionRes = await fetch('http://127.0.0.1:8791/api/sessions', {
      method: 'POST', headers, body: JSON.stringify({ groupId: group.id, name: 'one' }),
    });
    assert.equal(sessionRes.status, 201);
    const created = await sessionRes.json();

    const output = await shellOut(`ws://127.0.0.1:8791/ws?id=${created.id}`, {
      origin: 'http://127.0.0.1:8791', cookie,
    }, 'WEBTERMUX_OK');
    assert.match(output, /WEBTERMUX_OK/);

    const exitRes = await fetch('http://127.0.0.1:8791/api/sessions', {
      method: 'POST', headers, body: JSON.stringify({ groupId: group.id, name: 'gone' }),
    });
    const exiting = await exitRes.json();
    await shellExit(`ws://127.0.0.1:8791/ws?id=${exiting.id}`, {
      origin: 'http://127.0.0.1:8791', cookie,
    });
    const afterExit = await (await fetch('http://127.0.0.1:8791/api/state', { headers })).json();
    assert.ok(!afterExit.sessions.some((s) => s.id === exiting.id));

    child.kill('SIGTERM');
    await waitExit(child);
    assert.equal(child.exitCode, 0);
    const listed = spawnSync('tmux', ['-S', runtimePaths(serverPort).socket, 'list-sessions', '-F', '#{session_name}'], { encoding: 'utf8' });
    assert.ok(listed.stdout.split('\n').includes(created.id));

    child = boot(serverPort);
    await waitReady(child);
    const page2 = await fetch('http://127.0.0.1:8791/');
    const cookie2 = page2.headers.get('set-cookie').split(';')[0];
    const headers2 = { origin: 'http://127.0.0.1:8791', cookie: cookie2, 'content-type': 'application/json' };
    const state = await (await fetch('http://127.0.0.1:8791/api/state', { headers: headers2 })).json();
    assert.ok(state.groups.some((g) => g.id === group.id && g.name === 'task'));
    assert.ok(state.sessions.some((s) => s.id === created.id && s.name === 'one' && s.groupId === group.id));
    const again = await shellOut(`ws://127.0.0.1:8791/ws?id=${created.id}`, {
      origin: 'http://127.0.0.1:8791', cookie: cookie2,
    }, 'WEBTERMUX_STILL');
    assert.match(again, /WEBTERMUX_STILL/);

    const del = await fetch(`http://127.0.0.1:8791/api/sessions/${created.id}`, { method: 'DELETE', headers: headers2 });
    assert.equal(del.status, 204);
    const gone = spawnSync('tmux', ['-S', runtimePaths(serverPort).socket, 'list-sessions', '-F', '#{session_name}'], { encoding: 'utf8' });
    assert.ok(!`${gone.stdout || ''}`.includes(created.id));
    console.log('ok');
  } finally {
    if (child && child.exitCode === null && !child.signalCode) child.kill('SIGTERM');
    await waitExit(child);
    wipe(serverPort);
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
