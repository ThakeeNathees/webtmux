'use strict';

const assert = require('assert');
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const { WebSocket } = require('ws');
const { allow, pushChunk, MAX_BUFFER, runtimePaths } = require('../server.js');

const token = 'a'.repeat(64);
const port = 8787;

const unit = spawnSync('bash', [
  `${__dirname}/../scripts/common.sh`, 'render-unit',
  '/home/webtmux', '/usr/bin/node', '9000', '/usr/bin:/bin',
], { encoding: 'utf8' });
assert.equal(unit.status, 0, unit.stderr);
assert.match(unit.stdout, /WorkingDirectory=\/home\/webtmux\n/);
assert.match(unit.stdout, /Environment=NODE_ENV=production\n/);
assert.match(unit.stdout, /Environment=PORT=9000\n/);
assert.match(unit.stdout, /Environment=WEB_TMUX_HOST=127\.0\.0\.1\n/);
const lanUnit = spawnSync('bash', [
  `${__dirname}/../scripts/common.sh`, 'render-unit',
  '/home/webtmux', '/usr/bin/node', '9000', '/usr/bin:/bin', '0.0.0.0',
], { encoding: 'utf8' });
assert.match(lanUnit.stdout, /Environment=WEB_TMUX_HOST=0\.0\.0\.0\n/);
assert.match(lanUnit.stdout, /Environment=WEB_TMUX_ALLOW=\n/);
const render = (allowed) => spawnSync('bash', [
  `${__dirname}/../scripts/common.sh`, 'render-unit', '/home/webtmux', '/usr/bin/node', '9000', '/bin', '0.0.0.0', allowed,
], { encoding: 'utf8' });
assert.match(render('100.64.0.0/10,192.168.1.0/24').stdout, /WEB_TMUX_ALLOW=100\.64\.0\.0\/10,192\.168\.1\.0\/24\n/);
assert.notEqual(render('1.2.3.4/8\nExecStartPre=/bin/true').status, 0);

// By default only this machine and the tailnet get a connection.
const { connectionFilter } = require('../src/lib/network');
const tailnetOnly = connectionFilter('');
const peer = (remoteAddress, localAddress) => ({ remoteAddress, localAddress });
assert.equal(tailnetOnly(peer('127.0.0.1', '127.0.0.1')), true);
assert.equal(tailnetOnly(peer('100.101.1.2', '100.64.0.2')), true);
assert.equal(tailnetOnly(peer('192.168.1.50', '192.168.1.10')), false);
assert.equal(tailnetOnly(peer('192.168.1.50', '100.64.0.2')), false);
assert.equal(tailnetOnly(peer('100.101.1.2', '192.168.1.10')), false);
assert.equal(tailnetOnly(peer('100.128.0.1', '100.64.0.2')), false);
assert.equal(tailnetOnly(peer(undefined, undefined)), false);
assert.equal(connectionFilter('192.168.1.0/24')(peer('192.168.1.50', '192.168.1.10')), true);
for (const bad of ['192.168.1.0', 'wifi', '1.2.3.4/33', '1.2.3.4/']) assert.throws(() => connectionFilter(bad), /WEB_TMUX_ALLOW/);
assert.match(unit.stdout, /ExecStart=\/usr\/bin\/node server\.js\n/);
assert.match(unit.stdout, /Restart=on-failure\n/);
const badPort = spawnSync('bash', [
  `${__dirname}/../scripts/common.sh`, 'render-unit',
  '/home/webtmux', '/usr/bin/node', 'nope', '/bin',
], { encoding: 'utf8' });
assert.notEqual(badPort.status, 0);

const { summarize, tailscaleStatus } = require('../src/lib/tailscale');
const ts = summarize({
  BackendState: 'Running',
  Self: { HostName: 'laptop', DNSName: 'laptop.tailnet.ts.net.', TailscaleIPs: ['100.64.0.2', 'fd7a:115c::2'], Online: true },
});
assert.deepEqual(ts, {
  installed: true, state: 'Running', hostname: 'laptop', dns: 'laptop.tailnet.ts.net', ip: '100.64.0.2', online: true, peers: [],
});
const withPeer = summarize({
  BackendState: 'Running',
  Self: { HostName: 'laptop', DNSName: 'laptop.tailnet.ts.net.', TailscaleIPs: ['100.64.0.2'], Online: true },
  Peer: { a: { HostName: 'phone', DNSName: 'phone.tailnet.ts.net.', TailscaleIPs: ['100.64.0.3'], Online: false, OS: 'android' } },
});
assert.deepEqual(withPeer.peers, [{ hostname: 'phone', dns: 'phone.tailnet.ts.net', ip: '100.64.0.3', online: false, os: 'android' }]);
assert.deepEqual(tailscaleStatus(() => ({ error: Object.assign(new Error('spawn'), { code: 'ENOENT' }) })), { installed: false });
assert.deepEqual(tailscaleStatus(() => ({ status: 1, stdout: '' })), { installed: true, state: 'unavailable' });

const { capture, contentType } = require('../src/lib/screenshot');
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]);
assert.ok(capture(() => png).equals(png));
assert.equal(contentType(png), 'image/png');
assert.throws(() => capture(() => Buffer.alloc(0)), /screenshot failed/);

// setup-tailscale.sh skips finished steps and asks only for what is missing.
function setupStubs(dir, systemctl) {
  fs.mkdirSync(dir, { recursive: true });
  // Listing the rules is the only sudo call the script may make without asking.
  fs.writeFileSync(`${dir}/sudo`, `#!/bin/sh
if [ "$*" = "-n -k -l" ]; then
  echo "    (root) NOPASSWD: /usr/bin/tailscale up, /usr/bin/tailscale down"
  echo "    (root) NOPASSWD: /usr/local/bin/webtmux-awake on, /usr/local/bin/webtmux-awake off"
  exit 0
fi
echo "sudo should not run: $*" >&2
exit 99
`);
  fs.writeFileSync(`${dir}/systemctl`, systemctl);
  fs.writeFileSync(`${dir}/tailscale`, `#!/bin/sh
if [ "$1" = debug ]; then
  exit 0
fi
if [ "$1" = status ]; then
  printf '%s\\n' '{"BackendState":"Running","Self":{"HostName":"laptop","DNSName":"laptop.tail.ts.net.","TailscaleIPs":["100.9.9.9"],"Online":true}}'
  exit 0
fi
echo "unexpected tailscale: $*" >&2
exit 1
`);
  for (const name of ['sudo', 'systemctl', 'tailscale']) fs.chmodSync(`${dir}/${name}`, 0o755);
}

const setupScript = `${__dirname}/../scripts/setup-tailscale.sh`;
const readyDir = fs.mkdtempSync(require('os').tmpdir() + '/webtmux-ts-');
setupStubs(readyDir, `#!/bin/sh
case "$*" in
  "is-enabled tailscaled") echo enabled ;;
  "is-active tailscaled") echo active ;;
  is-enabled\\ *) echo masked ;;
  *) echo "unexpected systemctl: $*" >&2; exit 1 ;;
esac
`);
fs.mkdirSync(`${readyDir}/config/systemd/user`, { recursive: true });
fs.writeFileSync(`${readyDir}/config/systemd/user/webtmux.service`, 'Environment=WEB_TMUX_HOST=0.0.0.0\nEnvironment=PORT=8787\n');
const ready = spawnSync('bash', [setupScript], {
  encoding: 'utf8',
  input: '',
  env: {
    ...process.env, PATH: `${readyDir}:${process.env.PATH}`, XDG_CONFIG_HOME: `${readyDir}/config`,
    WEB_TMUX_LOGIND_DIR: `${readyDir}/logind`,
  },
});
assert.equal(ready.status, 0, ready.stdout + ready.stderr);
assert.match(ready.stdout, /Tailscale is already installed/);
assert.match(ready.stdout, /tailscaled is already enabled and running/);
assert.match(ready.stdout, /Already logged in at 100\.9\.9\.9 \(laptop\.tail\.ts\.net\)/);
assert.match(ready.stdout, /switch can already turn Tailscale off and on/);
assert.match(ready.stdout, /Suspend and hibernate are already disabled/);
assert.match(ready.stdout, /webtmux already accepts connections from other devices \(0\.0\.0\.0\)/);
assert.match(ready.stdout, /open http:\/\/100\.9\.9\.9:8787/);
assert.doesNotMatch(ready.stdout, /\[y\/n\]/);

// An older lid setting that leaves the screen unlocked is offered a fix.
fs.mkdirSync(`${readyDir}/logind`);
const lidFile = `${readyDir}/logind/webtmux-stay-awake.conf`;
const lidRun = (contents) => {
  fs.writeFileSync(lidFile, contents);
  return spawnSync('bash', [setupScript], {
    encoding: 'utf8',
    input: 'n\n',
    env: {
      ...process.env, PATH: `${readyDir}:${process.env.PATH}`, XDG_CONFIG_HOME: `${readyDir}/config`,
      WEB_TMUX_LOGIND_DIR: `${readyDir}/logind`,
    },
  });
};
assert.match(lidRun('[Login]\nHandleLidSwitch=ignore\n').stdout, /does not lock[\s\S]*\[y\/n\]/);
assert.doesNotMatch(lidRun('[Login]\nHandleLidSwitch=lock\nHandleLidSwitchDocked=ignore\n').stdout, /\[y\/n\]/);

// Logged in with no service installed yet: declining still ends cleanly.
const fresh = spawnSync('bash', [setupScript], {
  encoding: 'utf8',
  input: 'n\n',
  env: {
    ...process.env, PATH: `${readyDir}:${process.env.PATH}`, XDG_CONFIG_HOME: `${readyDir}/empty`,
    WEB_TMUX_LOGIND_DIR: `${readyDir}/none`,
  },
});
assert.equal(fresh.status, 0, fresh.stdout + fresh.stderr);
assert.match(fresh.stdout, /webtmux stays on this machine only/);
assert.match(fresh.stdout, /open http:\/\/100\.9\.9\.9:8787/);

// The root helper, run unprivileged against a temporary folder and a stand-in systemctl.
const awakeDir = fs.mkdtempSync(require('os').tmpdir() + '/webtmux-awake-');
fs.writeFileSync(`${awakeDir}/systemctl`, `#!/bin/sh\necho "$*" >> "${awakeDir}/calls"\n`, { mode: 0o755 });
const helper = (...args) => spawnSync(`${__dirname}/../scripts/webtmux-awake.sh`, args, {
  encoding: 'utf8',
  env: { ...process.env, WEB_TMUX_LOGIND_DIR: `${awakeDir}/logind`, WEB_TMUX_TEST_PATH: `${awakeDir}:/usr/bin:/bin` },
});
assert.equal(helper('on').status, 0);
assert.match(fs.readFileSync(`${awakeDir}/logind/webtmux-stay-awake.conf`, 'utf8'), /HandleLidSwitch=lock\n/);
assert.equal(helper('off').status, 0);
assert.ok(!fs.existsSync(`${awakeDir}/logind/webtmux-stay-awake.conf`));
assert.equal(fs.readFileSync(`${awakeDir}/calls`, 'utf8'), [
  'mask sleep.target suspend.target hibernate.target hybrid-sleep.target', 'reload systemd-logind',
  'unmask sleep.target suspend.target hibernate.target hybrid-sleep.target', 'reload systemd-logind', '',
].join('\n'));
for (const args of [[], ['maybe'], ['on', 'extra']]) assert.notEqual(helper(...args).status, 0);

const partialDir = fs.mkdtempSync(require('os').tmpdir() + '/webtmux-ts-');
setupStubs(partialDir, `#!/bin/sh
case "$*" in
  "is-enabled tailscaled") echo disabled; exit 1 ;;
  "is-active tailscaled") echo inactive; exit 3 ;;
  is-enabled\\ *) echo disabled; exit 1 ;;
  *) echo "unexpected systemctl: $*" >&2; exit 1 ;;
esac
`);
// This one has no sudo rules yet.
fs.writeFileSync(`${partialDir}/sudo`, '#!/bin/sh\nexit 99\n');
const partial = spawnSync('bash', [setupScript], {
  encoding: 'utf8',
  input: 'n\nn\nn\nn\n',
  env: {
    ...process.env, PATH: `${partialDir}:${process.env.PATH}`, XDG_CONFIG_HOME: `${partialDir}/config`,
    WEB_TMUX_LOGIND_DIR: `${partialDir}/logind`,
  },
});
assert.equal(partial.status, 0, partial.stdout + partial.stderr);
assert.match(partial.stdout, /Tailscale is already installed/);
assert.match(partial.stdout, /not enabled[\s\S]*\[y\/n\]/);
assert.match(partial.stdout, /Left tailscaled disabled/);
assert.match(partial.stdout, /not on your tailnet yet/);
assert.match(partial.stdout, /Sleep is what drops the laptop[\s\S]*\[y\/n\]/);
assert.match(partial.stdout, /Sleep stays as it is/);
assert.match(partial.stdout, /Add the Keep awake switch[\s\S]*\[y\/n\]/);
assert.match(partial.stdout, /Let your phone reach webtmux[\s\S]*\[y\/n\]/);
assert.match(partial.stdout, /webtmux stays on this machine only/);
assert.doesNotMatch(partial.stdout, /Log in now/);
assert.equal(partial.stderr, '');

const nowhere = fs.mkdtempSync(require('os').tmpdir() + '/webtmux-ts-');
fs.symlinkSync('/usr/bin/dirname', `${nowhere}/dirname`);
const absent = spawnSync('/bin/bash', [setupScript], {
  encoding: 'utf8',
  input: 'n\n',
  env: { ...process.env, PATH: nowhere },
});
assert.equal(absent.status, 0, absent.stdout + absent.stderr);
assert.match(absent.stdout, /Installing Tailscale\. Continue\?/);
assert.match(absent.stdout, /Left Tailscale uninstalled/);

const passwordDir = fs.mkdtempSync(require('os').tmpdir() + '/webtmux-pw-');
const setPassword = `${__dirname}/../scripts/set-password.sh`;
const shortPassword = spawnSync(setPassword, [], {
  encoding: 'utf8',
  input: 'short\n',
  env: { ...process.env, WEB_TMUX_CONFIG_DIR: passwordDir },
});
assert.notEqual(shortPassword.status, 0);
assert.match(shortPassword.stderr, /at least 12/);
const savedPassword = spawnSync(setPassword, [], {
  encoding: 'utf8',
  input: 'long-enough-password', // no newline at the end
  env: { ...process.env, WEB_TMUX_CONFIG_DIR: passwordDir },
});
assert.equal(savedPassword.status, 0, savedPassword.stdout + savedPassword.stderr);
const authFile = fs.readFileSync(`${passwordDir}/auth.json`, 'utf8');
assert.ok(!authFile.includes('long-enough-password'));
assert.equal(fs.statSync(`${passwordDir}/auth.json`).mode & 0o777, 0o600);

function req(method, url, headers, remoteAddress = '127.0.0.1') {
  return { method, url, headers, socket: { remoteAddress } };
}

// Another device: nothing without the cookie, whatever Host it claims.
const phone = '192.168.1.50';
const lan = `192.168.1.10:${port}`;
const cookieHeader = `termux=${token}`;
const loggedIn = (value) => value === token;
assert.equal(allow(req('GET', '/', { host: `127.0.0.1:${port}` }, phone), port, token, loggedIn), false);
assert.equal(allow({ method: 'GET', url: '/', headers: { host: `127.0.0.1:${port}` } }, port, token, loggedIn), false);
assert.equal(allow(req('GET', '/api/state', { host: lan, cookie: cookieHeader }, phone), port, token, loggedIn), true);
assert.equal(allow(req('GET', '/ws?id=1', { host: lan, cookie: cookieHeader, origin: `http://${lan}` }, phone), port, token, loggedIn), true);
assert.equal(allow(req('GET', '/ws?id=1', { host: lan, cookie: cookieHeader }, phone), port, token, loggedIn), false);
assert.equal(allow(req('POST', '/api/groups', { host: lan, cookie: cookieHeader, origin: 'http://evil.example' }, phone), port, token, loggedIn), false);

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
// Same for settings: never the owner's ~/.config.
process.env.WEB_TMUX_CONFIG_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'web-tmux-config-'));
// And for agent hooks: every test server runs the hook auto-update at boot, so without these it would
// rewrite the owner's real ~/.claude/settings.json and ~/.cursor/hooks.json once hooks are installed.
const hookHome = fs.mkdtempSync(path.join(os.tmpdir(), 'web-tmux-hooks-'));
process.env.WEB_TMUX_CLAUDE_SETTINGS = path.join(hookHome, 'claude', 'settings.json');
process.env.WEB_TMUX_CURSOR_HOOKS = path.join(hookHome, 'cursor', 'hooks.json');
process.env.WEB_TMUX_DATA_DIR = path.join(hookHome, 'data');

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

function boot(serverPort, extraEnv = {}) {
  const child = spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, ...extraEnv, PORT: String(serverPort) },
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
  while (!child.readLog().includes('webtmux http')) {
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
    assert.notEqual(tmux(paths.socket, ['show-environment', '-t', created.id, 'PORT']).status, 0);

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

// Phase 5: settings persist, are validated, and apply to new terminals.
async function settingsCheck() {
  const serverPort = 8795;
  wipe(serverPort);
  const paths = runtimePaths(serverPort);
  const settingsFile = path.join(process.env.WEB_TMUX_CONFIG_DIR, 'settings.json');
  fs.rmSync(settingsFile, { force: true });
  const startDir = fs.mkdtempSync(path.join(os.tmpdir(), 'web-tmux-start-'));
  const groupDir = fs.mkdtempSync(path.join(os.tmpdir(), 'web-tmux-gdir-'));
  let child = boot(serverPort);
  try {
    await waitReady(child);
    const c = await client(serverPort);
    const first = (await c.call('GET', '/api/settings')).body;
    assert.equal(first.settings.fontSize, 13);
    assert.equal(first.settings.scrollback, 2000);
    assert.equal(first.settings.startDir, null);
    assert.equal(first.settings.newTerminalPlacement, 'docked');
    assert.equal(first.settings.floatingWidth, 640);
    assert.equal(first.settings.floatingHeight, 400);
    assert.ok((await c.call('GET', '/api/state')).body.settings, 'state carries settings for the client');

    // Validation: bad values and unknown keys are refused, and nothing is half-applied.
    for (const bad of [{ fontSize: 99 }, { fontSize: '14' }, { cursorStyle: 'beam' }, { scrollback: 5 },
      { startDir: 'relative' }, { startDir: '/no/such/web-tmux' }, { shell: '/no/such/shell' }, { shell: 'bash' },
      { theme: 'neon' }, { cursorBlink: 'yes' }, { nope: 1 }, { leader: 'KeyA' }, { bindings: { close: 'h' } },
      { focusRepeat: 1 }, { newTerminalPlacement: 'side' }, { floatingWidth: 10 }, { floatingHeight: 9 }]) {
      const r = await c.call('PATCH', '/api/settings', bad);
      assert.equal(r.status, 400, `accepted ${JSON.stringify(bad)}`);
    }
    assert.equal((await c.call('PATCH', '/api/settings', { fontSize: 15, cursorStyle: 'beam' })).status, 400);
    assert.equal((await c.call('GET', '/api/settings')).body.settings.fontSize, 13, 'no partial update');
    assert.equal((await c.call('PATCH', '/api/settings', { newTerminalPlacement: 'tab' })).status, 200);

    const shell = fs.existsSync('/bin/sh') ? '/bin/sh' : '/usr/bin/sh';
    const saved = await c.call('PATCH', '/api/settings', {
      fontSize: 15, cursorStyle: 'bar', cursorBlink: false, scrollback: 5000, startDir, shell, theme: 'light',
      newTerminalPlacement: 'floating', floatingWidth: 800, floatingHeight: 500,
    });
    assert.equal(saved.status, 200);
    assert.equal(saved.body.settings.fontSize, 15);
    assert.ok(fs.existsSync(settingsFile), 'settings written');
    assert.equal(JSON.parse(fs.readFileSync(settingsFile, 'utf8')).fontSize, 15);

    // New terminals: Settings start directory, scrollback and shell.
    const g = (await c.call('POST', '/api/groups', { name: 'settings' })).body;
    const fmt = '#{pane_current_path}\t#{history_limit}\t#{pane_current_command}';
    const [cwd, limit, cmd] = tmux(paths.socket, ['display', '-p', '-t', g.session.id, fmt]).stdout.trim().split('\t');
    assert.equal(fs.realpathSync(cwd), fs.realpathSync(startDir));
    assert.equal(limit, '5000');
    assert.equal(cmd, path.basename(shell));
    // The group's own directory wins over the Settings default.
    assert.equal((await c.call('PATCH', `/api/groups/${g.id}`, { dir: groupDir })).status, 200);
    const inGroup = (await c.call('POST', '/api/sessions', { groupId: g.id })).body;
    const cwd2 = tmux(paths.socket, ['display', '-p', '-t', inGroup.id, '#{pane_current_path}']).stdout.trim();
    assert.equal(fs.realpathSync(cwd2), fs.realpathSync(groupDir));
    // A missing group directory falls back to the Settings default and says so.
    fs.rmdirSync(groupDir);
    const fellBack = (await c.call('POST', '/api/sessions', { groupId: g.id })).body;
    assert.match(fellBack.notice, /missing, started in/);
    const cwd3 = tmux(paths.socket, ['display', '-p', '-t', fellBack.id, '#{pane_current_path}']).stdout.trim();
    assert.equal(fs.realpathSync(cwd3), fs.realpathSync(startDir));

    const keys = (await c.call('PATCH', '/api/settings', { leader: 'Alt+KeyA', bindings: { close: 'x' }, focusRepeat: false, keyHints: false })).body.settings;
    assert.deepEqual([keys.leader, keys.bindings, keys.focusRepeat, keys.keyHints], ['Alt+KeyA', { close: 'x' }, false, false]);
    assert.equal((await c.call('PATCH', '/api/settings', { keyHints: 'yes' })).status, 400);
    // null resets one key to its default.
    assert.equal((await c.call('PATCH', '/api/settings', { cursorBlink: null })).body.settings.cursorBlink, true);

    // Restart: settings persist.
    await stop(child);
    child = boot(serverPort);
    await waitReady(child);
    const c2 = await client(serverPort);
    const after = (await c2.call('GET', '/api/settings')).body.settings;
    assert.deepEqual(
      { fontSize: after.fontSize, cursorStyle: after.cursorStyle, scrollback: after.scrollback, startDir: after.startDir, shell: after.shell, theme: after.theme, newTerminalPlacement: after.newTerminalPlacement, floatingWidth: after.floatingWidth, floatingHeight: after.floatingHeight },
      { fontSize: 15, cursorStyle: 'bar', scrollback: 5000, startDir, shell, theme: 'light', newTerminalPlacement: 'floating', floatingWidth: 800, floatingHeight: 500 },
    );
    await stop(child);

    // An unreadable settings file is moved aside and defaults apply.
    fs.writeFileSync(settingsFile, '{broken');
    child = boot(serverPort);
    await waitReady(child);
    const c3 = await client(serverPort);
    assert.equal((await c3.call('GET', '/api/settings')).body.settings.fontSize, 13);
    assert.ok(fs.readdirSync(process.env.WEB_TMUX_CONFIG_DIR).some((n) => n.startsWith('settings.json.bad-')));
  } finally {
    await stop(child);
    wipe(serverPort);
    fs.rmSync(startDir, { recursive: true, force: true });
    fs.rmSync(groupDir, { recursive: true, force: true });
    fs.rmSync(settingsFile, { force: true });
  }
}

// Phase 6a: machine memory matches `free`, and a busy process shows up in its group's CPU.
async function usageCheck() {
  const serverPort = 8796;
  wipe(serverPort);
  const child = boot(serverPort, { WEB_TMUX_USAGE_MS: '1000' });
  try {
    await waitReady(child);
    const c = await client(serverPort);
    const busyGroup = (await c.call('POST', '/api/groups', { name: 'busy' })).body;
    const idleGroup = (await c.call('POST', '/api/groups', { name: 'idle' })).body;

    if (fs.existsSync('/proc/meminfo')) {
      const usage = (await c.call('GET', '/api/usage')).body;
      const [, total, , , , , available] = spawnSync('free', ['-b'], { encoding: 'utf8' }).stdout.split('\n')[1].split(/\s+/).map(Number);
      const freePercent = ((total - available) / total) * 100;
      assert.equal(usage.machine.total, total, 'total memory matches free');
      assert.ok(Math.abs(usage.machine.percent - freePercent) < 3, `memory ${usage.machine.percent}% vs free ${freePercent.toFixed(1)}%`);
    }

    await shellRun(c.ws(busyGroup.session.id), c.wsHeaders, 'yes > /dev/null & echo Y_$((1+1))', 'Y_2');
    // One busy core out of N is 100/N percent of the machine; wait for two samples after it started.
    const cores = require('os').cpus().length;
    let usage;
    for (let i = 0; i < 12; i += 1) {
      await wait(1000);
      usage = (await c.call('GET', '/api/state')).body.usage;
      if ((usage.groups[busyGroup.id]?.cpu || 0) > 50 / cores) break;
    }
    const busy = usage.groups[busyGroup.id];
    const idle = usage.groups[idleGroup.id];
    assert.ok(busy.cpu > 50 / cores, `busy group cpu ${busy.cpu}% (cores ${cores})`);
    assert.ok(idle.cpu !== null && idle.cpu < busy.cpu / 4, `idle group cpu ${idle.cpu}%`);
    assert.ok(busy.mem > 0 && busy.memPercent >= 0, 'group memory measured');
    assert.ok(usage.sessions[busyGroup.session.id].cpu > 0, 'per-terminal breakdown');
    await shellRun(c.ws(busyGroup.session.id), c.wsHeaders, 'kill %1; echo K_$((2+2))', 'K_4');
  } finally {
    await stop(child);
    wipe(serverPort);
  }
}

// Phase 7: the leader key state machine, with fake events and a fake timer.
async function leaderCheck() {
  const { createLeader } = await import('../src/lib/keys.mjs');
  const keyDefaults = require('../src/lib/key-defaults');
  let timerFn = null;
  const actions = [];
  const states = [];
  let config = {};
  const m = createLeader({
    config: () => config,
    onAction: (a) => actions.push(a),
    onState: (st) => states.push(st),
    setTimer: (fn) => { timerFn = fn; return 1; },
    clearTimer: () => { timerFn = null; },
  });
  const ev = (key, code, mods = {}) => ({
    key, code, ctrlKey: !!mods.ctrl, shiftKey: !!mods.shift, altKey: !!mods.alt, metaKey: !!mods.meta,
  });
  const LEADER = ev(';', 'Semicolon', { ctrl: true });

  // Ordinary typing passes, including Ctrl+; lookalikes with other modifiers.
  assert.equal(m.handle(ev('l', 'KeyL')), 'pass');
  assert.equal(m.handle(ev(':', 'Semicolon', { shift: true })), 'pass');
  // leader l → focus right, then repeat: l again within the window → focus right again.
  assert.equal(m.handle(LEADER), 'consume');
  assert.equal(m.state(), 'leader');
  assert.equal(m.handle(ev('Control', 'ControlLeft', { ctrl: true })), 'consume', 'modifier alone waits');
  assert.equal(m.handle(ev('l', 'KeyL')), 'consume');
  assert.equal(m.handle(ev('l', 'KeyL')), 'consume');
  assert.deepEqual(actions.splice(0), ['focusRight', 'focusRight']);
  // A non-focus key ends the repeat and is typed normally.
  assert.equal(m.handle(ev('x', 'KeyX')), 'pass');
  assert.equal(m.state(), 'idle');
  // Ctrl still held on the second key counts the same.
  m.handle(LEADER);
  assert.equal(m.handle(ev('h', 'KeyH', { ctrl: true })), 'consume');
  assert.deepEqual(actions.splice(0), ['focusLeft']);
  timerFn && timerFn();
  // Shift gives the move actions; digits jump to groups; ':' is the palette.
  m.handle(LEADER); m.handle(ev('L', 'KeyL', { shift: true }));
  m.handle(LEADER); m.handle(ev('3', 'Digit3'));
  m.handle(LEADER); m.handle(ev(':', 'Semicolon', { shift: true }));
  assert.deepEqual(actions.splice(0), ['moveRight', 'group3', 'palette']);
  // Leader twice passes the second one on; Esc and unknown keys cancel without typing.
  m.handle(LEADER);
  assert.equal(m.handle(LEADER), 'pass');
  assert.equal(m.state(), 'idle');
  m.handle(LEADER);
  assert.equal(m.handle(ev('Escape', 'Escape')), 'consume');
  m.handle(LEADER);
  assert.equal(m.handle(ev('y', 'KeyY')), 'consume');
  assert.deepEqual(actions.splice(0), []);
  // Timeout cancels.
  m.handle(LEADER);
  assert.ok(timerFn, 'timeout armed');
  timerFn();
  assert.equal(m.state(), 'idle');
  assert.equal(m.handle(ev('l', 'KeyL')), 'pass');
  // Custom leader and bindings, repeat off.
  config = { leader: 'Alt+KeyA', bindings: { focusRight: 'n' }, repeat: false };
  assert.equal(m.handle(LEADER), 'pass', 'old leader no longer special');
  assert.equal(m.handle(ev('a', 'KeyA', { alt: true })), 'consume');
  assert.equal(m.handle(ev('n', 'KeyN')), 'consume');
  assert.equal(m.handle(ev('n', 'KeyN')), 'pass', 'no repeat');
  assert.deepEqual(actions.splice(0), ['focusRight']);
  // With the key hint popup on, the leader waits without a timeout.
  timerFn = null;
  config = { timeout: false };
  m.handle(LEADER);
  assert.equal(m.state(), 'leader');
  assert.equal(timerFn, null, 'no timeout while hints are shown');
  assert.equal(m.handle(ev('q', 'KeyQ')), 'consume');
  assert.deepEqual(actions.splice(0), ['close']);
  // Composition (IME) is never intercepted.
  config = {};
  assert.equal(m.handle({ ...LEADER, isComposing: true }), 'pass');

  // Settings validation helpers.
  assert.ok(keyDefaults.parseLeader('Ctrl+Semicolon'));
  assert.ok(keyDefaults.parseLeader('Ctrl+Shift+KeyB'));
  assert.equal(keyDefaults.parseLeader('Semicolon'), null, 'needs Ctrl, Alt or Meta');
  assert.equal(keyDefaults.parseLeader('Shift+KeyA'), null);
  assert.equal(keyDefaults.parseLeader('Ctrl+Ctrl+KeyA'), null);
  assert.equal(keyDefaults.parseLeader('Ctrl+Bogus'), null);
  assert.deepEqual(keyDefaults.checkBindings({ focusRight: 'n' }).value, { focusRight: 'n' });
  assert.match(keyDefaults.checkBindings({ focusRight: 'h' }).error, /used by both/);
  assert.deepEqual(keyDefaults.checkBindings({ maximize: 'z', focusRight: 'n' }).value, { focusRight: 'n' });
  assert.match(keyDefaults.checkBindings({ nope: 'x' }).error, /unknown action/);
  assert.match(keyDefaults.checkBindings({ close: 'ab' }).error, /single key/);
  assert.deepEqual(keyDefaults.checkBindings({ close: 'q' }).value, {}, 'defaults are not stored');
}

// Phase 9: the hook script, run directly against a web-tmux-named tmux server.
async function hookScriptCheck() {
  const hooks = require('../src/lib/hooks');
  hooks.writeScript();
  const script = hooks.scriptPath();
  assert.ok(script.startsWith(hookHome), 'script goes to the test data dir');
  const sock = runtimePaths(8797).socket;
  const legacy = runtimePaths(8797).legacySocket;
  const foreign = path.join(os.tmpdir(), `not-web-tmux-${process.pid}.sock`);
  for (const sk of [sock, legacy, foreign]) tmux(sk, ['kill-server']);
  try {
    for (const sk of [sock, legacy, foreign]) assert.equal(tmux(sk, ['new-session', '-d', '-s', 'h', 'sh']).status, 0);
    const pane = (sk) => tmux(sk, ['display', '-p', '-t', 'h', '#{pane_id}']).stdout.trim();
    const state = (sk) => tmux(sk, ['show-options', '-p', '-v', '-t', 'h', '@wt_state']).stdout.trim();
    const run = (agent, event, payload, env) => {
      const t = Date.now();
      const r = spawnSync(script, [agent, event], {
        input: JSON.stringify(payload), encoding: 'utf8', timeout: 5000,
        env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env },
      });
      assert.equal(r.status, 0, `${agent} ${event} exit ${r.status}`);
      assert.equal(r.stdout, '', 'prints nothing');
      return Date.now() - t;
    };
    const inPane = (sk) => ({ TMUX: `${sk},1,0`, TMUX_PANE: pane(sk) });

    run('claude', 'UserPromptSubmit', { prompt: 'x' }, inPane(sock));
    assert.equal(state(sock), 'working');
    run('claude', 'PermissionRequest', { tool_name: 'AskUserQuestion' }, inPane(sock));
    assert.equal(state(sock), 'needs');
    run('claude', 'Stop', { background_tasks: [{ id: 'b', status: 'running' }] }, inPane(sock));
    assert.equal(state(sock), 'working', 'Stop with running background tasks stays working');
    run('claude', 'Stop', { background_tasks: [], last_assistant_message: 'quote "cursor_version": 1 inside text' }, inPane(sock));
    assert.equal(state(sock), 'done', 'text inside a string value is not a key');
    run('claude', 'UserPromptSubmit', { cursor_version: '2026.1' }, inPane(sock));
    assert.equal(state(sock), 'done', 'Claude hooks fired by Cursor are ignored');
    run('claude', 'StopFailure', {}, inPane(sock));
    assert.equal(state(sock), 'error');
    run('cursor', 'beforeSubmitPrompt', {}, inPane(sock));
    assert.equal(state(sock), 'working');
    run('cursor', 'stop', { status: 'aborted' }, inPane(sock));
    run('cursor', 'stop', { status: 'error' }, inPane(sock));
    assert.equal(state(sock), 'idle', 'aborted then error is an interrupt, not a failure');
    tmux(sock, ['set-option', '-p', '-t', 'h', '@wt_aborted', '1']);
    run('cursor', 'stop', { status: 'error' }, inPane(sock));
    assert.equal(state(sock), 'error');
    run('cursor', 'stop', { status: 'completed' }, inPane(sock));
    assert.equal(state(sock), 'done');
    assert.equal(tmux(sock, ['show-options', '-p', '-v', '-t', 'h', '@wt_agent']).stdout.trim(), 'cursor');
    // The legacy socket name (sessions from before phase 3) works too.
    run('claude', 'UserPromptSubmit', {}, inPane(legacy));
    assert.equal(state(legacy), 'working');
    // A pane in someone else's tmux is left alone, and quickly.
    const took = run('claude', 'UserPromptSubmit', {}, inPane(foreign));
    assert.equal(state(foreign), '');
    assert.ok(took < 1500, `foreign socket took ${took} ms`);
    // Outside tmux: exits 0 and prints nothing.
    run('claude', 'Stop', {}, {});
    // No TMUX_PANE: found through the parent processes.
    tmux(sock, ['send-keys', '-t', 'h', `env -u TMUX -u TMUX_PANE sh -c "echo {} | ${script} claude UserPromptSubmit"`, 'Enter']);
    tmux(sock, ['set-option', '-p', '-t', 'h', '@wt_state', 'idle']);
    tmux(sock, ['send-keys', '-t', 'h', `env -u TMUX -u TMUX_PANE sh -c "echo {} | ${script} claude UserPromptSubmit"`, 'Enter']);
    for (let i = 0; i < 30 && state(sock) !== 'working'; i += 1) await wait(100);
    assert.equal(state(sock), 'working', 'pane found without TMUX_PANE');
  } finally {
    for (const sk of [sock, legacy, foreign]) { tmux(sk, ['kill-server']); fs.rmSync(sk, { force: true }); }
  }
}

// Phase 9: install and remove through the API, on temp copies of the agents' files.
async function hookFilesCheck() {
  const hooks = require('../src/lib/hooks');
  const claudeFile = process.env.WEB_TMUX_CLAUDE_SETTINGS;
  const cursorFile = process.env.WEB_TMUX_CURSOR_HOOKS;
  const cursorTarget = path.join(hookHome, 'dotfiles', 'cursor-hooks.json');
  fs.mkdirSync(path.dirname(claudeFile), { recursive: true });
  fs.mkdirSync(path.dirname(cursorFile), { recursive: true });
  fs.mkdirSync(path.dirname(cursorTarget), { recursive: true });
  const userClaude = { model: 'opus', statusLine: { type: 'command' }, hooks: { Stop: [{ matcher: '', hooks: [{ type: 'command', command: 'echo user-stop' }] }] } };
  const userCursor = { version: 1, hooks: { sessionStart: [{ command: 'user-start.sh', timeout: 15 }], beforeSubmitPrompt: [{ command: 'user-submit.sh', timeout: 15 }] } };
  fs.writeFileSync(claudeFile, JSON.stringify(userClaude, null, 2), { mode: 0o600 });
  fs.writeFileSync(cursorTarget, JSON.stringify(userCursor, null, 2));
  fs.symlinkSync(cursorTarget, cursorFile);
  const ours = (cmd) => typeof cmd === 'string' && cmd.includes(hooks.MARKER);

  const serverPort = 8797;
  wipe(serverPort);
  let child = boot(serverPort);
  try {
    await waitReady(child);
    const c = await client(serverPort);
    let st = (await c.call('GET', '/api/hooks')).body.agents;
    assert.deepEqual(st.map((a) => [a.agent, a.installed]), [['claude', false], ['cursor', false]]);

    const pv = (await c.call('GET', '/api/hooks/claude/preview?action=install')).body;
    assert.equal(JSON.parse(pv.before).model, 'opus');
    assert.ok(pv.after.includes(hooks.MARKER));
    assert.ok(!JSON.parse(fs.readFileSync(claudeFile, 'utf8')).hooks.UserPromptSubmit, 'preview writes nothing');

    assert.equal((await c.call('POST', '/api/hooks/claude/install')).status, 200);
    const once = fs.readFileSync(claudeFile, 'utf8');
    const cl = JSON.parse(once);
    assert.equal(cl.model, 'opus');
    assert.deepEqual(cl.statusLine, { type: 'command' });
    assert.ok(cl.hooks.Stop.some((g) => g.hooks.some((h) => h.command === 'echo user-stop')), 'user hook kept');
    for (const ev of hooks.CLAUDE_EVENTS) assert.ok(cl.hooks[ev].some((g) => g.hooks.some((h) => ours(h.command))), `${ev} installed`);
    assert.equal((fs.statSync(claudeFile).mode & 0o777), 0o600, 'file mode kept');
    assert.ok(fs.readdirSync(path.dirname(claudeFile)).some((n) => n.includes('.web-tmux-backup-')), 'backup written');
    assert.equal((await c.call('POST', '/api/hooks/claude/install')).status, 200);
    assert.equal(fs.readFileSync(claudeFile, 'utf8'), once, 'install is idempotent');

    assert.equal((await c.call('POST', '/api/hooks/cursor/install')).status, 200);
    assert.ok(fs.lstatSync(cursorFile).isSymbolicLink(), 'symlink kept');
    const cu = JSON.parse(fs.readFileSync(cursorTarget, 'utf8'));
    assert.equal(cu.hooks.sessionStart[0].command, 'user-start.sh');
    assert.ok(cu.hooks.beforeSubmitPrompt.some((h) => h.command === 'user-submit.sh'));
    for (const ev of hooks.CURSOR_EVENTS) assert.ok(cu.hooks[ev].some((h) => ours(h.command)), `cursor ${ev} installed`);

    st = (await c.call('GET', '/api/hooks')).body.agents;
    assert.ok(st.every((a) => a.installed && a.scriptReady));

    // A file that isn't valid JSON is refused and left byte for byte.
    const good = fs.readFileSync(claudeFile, 'utf8');
    fs.writeFileSync(claudeFile, '{ "model": "opus", oops');
    const refused = await c.call('POST', '/api/hooks/claude/remove');
    assert.equal(refused.status, 409);
    assert.equal(fs.readFileSync(claudeFile, 'utf8'), '{ "model": "opus", oops');
    assert.equal((await c.call('GET', '/api/hooks')).body.agents[0].error !== null, true);
    fs.writeFileSync(claudeFile, good);

    // Auto-update at start: an old entry is rewritten; a file with no web-tmux entries is not touched.
    const stale = JSON.parse(good);
    stale.hooks.Stop.find((g) => g.hooks.some((h) => ours(h.command))).hooks[0].command = `old-script ${hooks.MARKER}`;
    fs.writeFileSync(claudeFile, JSON.stringify(stale, null, 2));
    assert.equal((await c.call('POST', '/api/hooks/cursor/remove')).status, 200);
    const cursorAfterRemove = fs.readFileSync(cursorTarget, 'utf8');
    assert.deepEqual(JSON.parse(cursorAfterRemove), userCursor, 'remove leaves exactly the user entries');
    await stop(child);
    child = boot(serverPort);
    await waitReady(child);
    assert.match(child.readLog(), /updated hooks for claude/);
    assert.ok(!fs.readFileSync(claudeFile, 'utf8').includes('old-script'));
    assert.equal(fs.readFileSync(cursorTarget, 'utf8'), cursorAfterRemove, 'cursor file not touched');

    // Status reaches /api/state, the owner seeing Done clears it, and Ctrl+C clears Working.
    const c2 = await client(serverPort);
    const g = (await c2.call('POST', '/api/groups', { name: 'agents' })).body;
    const sid = g.session.id;
    const paneId = tmux(runtimePaths(serverPort).socket, ['display', '-p', '-t', sid, '#{pane_id}']).stdout.trim();
    spawnSync(hooks.scriptPath(), ['claude', 'Stop'], {
      input: '{}', env: { PATH: process.env.PATH, TMUX: `${runtimePaths(serverPort).socket},1,0`, TMUX_PANE: paneId },
    });
    let s;
    for (let i = 0; i < 30; i += 1) {
      s = (await c2.call('GET', '/api/state')).body.sessions.find((x) => x.id === sid);
      if (s.status.state === 'done') break;
      await wait(200);
    }
    assert.deepEqual([s.status.state, s.status.agent], ['done', 'claude']);
    assert.ok(s.status.at > 0);
    assert.equal((await c2.call('POST', `/api/sessions/${sid}/ack`)).body.status.state, 'idle');
    spawnSync(hooks.scriptPath(), ['claude', 'UserPromptSubmit'], {
      input: '{}', env: { PATH: process.env.PATH, TMUX: `${runtimePaths(serverPort).socket},1,0`, TMUX_PANE: paneId },
    });
    for (let i = 0; i < 30; i += 1) {
      s = (await c2.call('GET', '/api/state')).body.sessions.find((x) => x.id === sid);
      if (s.status.state === 'working') break;
      await wait(200);
    }
    assert.equal(s.status.state, 'working');
    const sock2 = new WebSocket(c2.ws(sid), { headers: c2.wsHeaders });
    await new Promise((resolve, reject) => { sock2.on('open', resolve); sock2.on('error', reject); });
    sock2.send(Buffer.from('\x03'));
    for (let i = 0; i < 30; i += 1) {
      s = (await c2.call('GET', '/api/state')).body.sessions.find((x) => x.id === sid);
      if (s.status.state === 'idle') break;
      await wait(100);
    }
    sock2.close();
    assert.ok(s, 'a Ctrl+C right after connecting must not end the session (it reattaches)');
    assert.equal(s.status.state, 'idle', 'Ctrl+C in a working window shows Idle');
    assert.match(await shellRun(c2.ws(sid), c2.wsHeaders, 'echo R_$((1+1))', 'R_2'), /R_2/);
    assert.ok((await c2.call('GET', '/api/hooks')).body.agents[0].lastEvent > 0, 'last event per agent');

    // Remove Claude: only the user's original content remains.
    assert.equal((await c2.call('POST', '/api/hooks/claude/remove')).status, 200);
    assert.deepEqual(JSON.parse(fs.readFileSync(claudeFile, 'utf8')), userClaude);
  } finally {
    await stop(child);
    wipe(serverPort);
  }
}

// Network access: another device logs in with the password; a claimed local Host gets it nothing.
async function lanCheck() {
  const serverPort = 8795;
  const address = Object.values(os.networkInterfaces()).flat()
    .find((a) => a.family === 'IPv4' && !a.internal)?.address;
  if (!address) { console.log('skipped: network login check (no network address)'); return; }
  const auth = require('../src/lib/auth');

  // Without a password the server refuses to listen on the network.
  const refused = boot(serverPort, { WEB_TMUX_HOST: '0.0.0.0' });
  await new Promise((r) => refused.once('exit', r));
  assert.notEqual(refused.exitCode, 0);
  assert.match(refused.readLog(), /set a password/);

  const password = require('crypto').randomBytes(12).toString('hex');
  await auth.setPassword(password);
  assert.equal(fs.statSync(auth.authPath()).mode & 0o777, 0o600);
  assert.ok(!fs.readFileSync(auth.authPath(), 'utf8').includes(password));
  wipe(serverPort);
  // A stand-in tailscale: the real one must never be disconnected by a test.
  const stubDir = fs.mkdtempSync(path.join(os.tmpdir(), 'web-tmux-switch-'));
  const calls = path.join(stubDir, 'calls');
  const failing = path.join(stubDir, 'fail');
  fs.writeFileSync(path.join(stubDir, 'tailscale'), `#!/bin/sh
[ "$1" = status ] && exit 1
echo "$1" >> "${calls}"
if [ -f "${failing}" ]; then echo "Access denied: $1" >&2; exit 1; fi
`, { mode: 0o755 });
  // A stand-in sudo too, so a refused command can never reach the real one.
  fs.writeFileSync(path.join(stubDir, 'sudo'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  fs.writeFileSync(path.join(stubDir, 'systemctl'), '#!/bin/sh\nfor t in 1 2 3 4; do echo masked; done\n', { mode: 0o755 });
  const env = {
    WEB_TMUX_HOST: '0.0.0.0', WEB_TMUX_ALLOW: `${address}/32`, PATH: `${stubDir}:${process.env.PATH}`,
  };
  let child = boot(serverPort, env);
  try {
    await waitReady(child);
    const base = `http://${address}:${serverPort}`;
    const get = (url, headers) => fetch(`${base}${url}`, { headers, redirect: 'manual' });
    const login = (value, headers = {}) => fetch(`${base}/login`, {
      method: 'POST', redirect: 'manual', headers, body: new URLSearchParams({ password: value }),
    });

    const front = await get('/');
    assert.equal(front.status, 303);
    assert.equal(front.headers.get('location'), '/login');
    assert.equal(front.headers.get('set-cookie'), null);
    assert.equal((await get('/login')).status, 200);
    const api = await get('/api/state');
    assert.equal(api.status, 401);
    assert.equal(api.headers.get('set-cookie'), null);

    // fetch won't send a made-up Host, so use http directly.
    for (const url of ['/', '/api/state']) {
      const spoofed = await new Promise((resolve, reject) => {
        require('http').get({ host: address, port: serverPort, path: url, headers: { host: `127.0.0.1:${serverPort}` } }, resolve).on('error', reject);
      });
      spoofed.resume();
      assert.notEqual(spoofed.statusCode, 200);
      assert.equal(spoofed.headers['set-cookie'], undefined);
    }

    assert.equal((await login(password, { origin: 'http://evil.example' })).status, 403);
    const wrong = await login('not-the-password');
    assert.equal(wrong.status, 401);
    assert.equal(wrong.headers.get('set-cookie'), null);
    const right = await login(password, { origin: base });
    assert.equal(right.status, 303);
    const cookie = right.headers.get('set-cookie').split(';')[0];
    assert.equal((await get('/', { cookie })).status, 200);
    assert.equal((await get('/api/state', { cookie })).status, 200);

    const made = await fetch(`${base}/api/groups`, {
      method: 'POST', headers: { cookie, origin: base, 'content-type': 'application/json' }, body: '{}',
    });
    assert.equal(made.status, 201);
    const sid = (await made.json()).session.id;
    const url = `ws://${address}:${serverPort}/ws?id=${sid}`;
    assert.match(await shellRun(url, { cookie, origin: base }, 'echo PHONE_$((1+1))', 'PHONE_2'), /PHONE_2/);
    await assert.rejects(shellRun(url, { origin: base }, 'true', 'x'), /403/);

    // This machine still needs no password.
    assert.ok((await client(serverPort)).cookie);

    // The dashboard switch. Another device may turn access off, never on.
    const flip = (on, who) => fetch(`${base}/api/remote`, {
      method: 'POST', headers: { cookie: who, origin: base, 'content-type': 'application/json' }, body: JSON.stringify({ on }),
    });
    const reachable = () => fetch(`${base}/login`, { signal: AbortSignal.timeout(2000) }).then(() => true, () => false);
    assert.equal((await flip(true, cookie)).status, 403);
    assert.equal((await flip('off', cookie)).status, 400);

    const watching = new WebSocket(url, { headers: { cookie, origin: base } });
    await new Promise((resolve, reject) => { watching.on('open', resolve); watching.on('error', reject); });
    const dropped = new Promise((resolve) => watching.on('close', resolve));
    assert.equal((await flip(false, cookie)).status, 202);
    await dropped;
    await wait(200);
    assert.equal(await reachable(), false, 'nothing listens on the network after turning off');
    assert.equal(fs.readFileSync(calls, 'utf8'), 'down\n');
    let here = await client(serverPort);
    assert.deepEqual((await here.call('GET', '/api/state')).body.remote, { allowed: false, exposed: false, beyondTailnet: false });

    // It stays off across a restart.
    await stop(child);
    child = boot(serverPort, env);
    await waitReady(child);
    assert.match(child.readLog(), /http:\/\/127\.0\.0\.1:8795/);
    assert.equal(await reachable(), false);
    here = await client(serverPort);

    // A failed connect leaves access closed.
    fs.writeFileSync(failing, '');
    const denied = await here.call('POST', '/api/remote', { on: true });
    assert.match(denied.body.error, /needs permission/);
    assert.equal(denied.body.allowed, false);
    assert.equal(await reachable(), false);

    fs.rmSync(failing);
    assert.deepEqual((await here.call('POST', '/api/remote', { on: true })).body, { allowed: true, exposed: true, beyondTailnet: true });
    assert.equal(await reachable(), true);
    assert.equal((await get('/api/state', { cookie })).status, 401, 'devices logged in before must log in again');
    const again = (await login(password, { origin: base })).headers.get('set-cookie').split(';')[0];
    assert.equal((await get('/api/state', { cookie: again })).status, 200);

    // From this machine: access closes even when Tailscale refuses to disconnect, and the open page recovers.
    here = await client(serverPort);
    fs.writeFileSync(failing, '');
    const half = await here.call('POST', '/api/remote', { on: false });
    assert.equal(half.body.allowed, false);
    assert.match(half.body.error, /needs permission/);
    assert.equal(await reachable(), false);
    assert.equal((await here.call('GET', '/api/state')).status, 200, 'this machine stays logged in');
    fs.rmSync(failing);
    here = await client(serverPort);
    assert.equal((await here.call('POST', '/api/remote', { on: true })).body.exposed, true);

    // Keep awake: this sudo stand-in refuses, and the dashboard is told how to allow it.
    here = await client(serverPort);
    const refusedAwake = await here.call('POST', '/api/awake', { on: false });
    assert.match(refusedAwake.body.error, /setup-tailscale/);
    assert.deepEqual([refusedAwake.body.supported, refusedAwake.body.on], [true, true]);
    assert.equal((await here.call('POST', '/api/awake', { on: 'no' })).status, 400);
    assert.equal((await fetch(`${base}/api/awake`, { method: 'POST', headers: { origin: base }, body: '{"on":false}' })).status, 401);

    // Changing the password ends other devices' logins, open terminals included.
    const old = (await login(password, { origin: base })).headers.get('set-cookie').split(';')[0];
    const open = new WebSocket(url, { headers: { cookie: old, origin: base } });
    await new Promise((resolve, reject) => { open.on('open', resolve); open.on('error', reject); });
    const ended = new Promise((resolve) => open.on('close', resolve));
    const changed = require('crypto').randomBytes(12).toString('hex');
    await auth.setPassword(changed);
    await ended;
    assert.equal((await get('/api/state', { cookie: old })).status, 401);
    // This machine's own token is no use to another device.
    assert.equal((await get('/api/state', { cookie: (await client(serverPort)).cookie })).status, 401);

    // A login expires.
    const hash = await auth.checkPassword(changed);
    const id = auth.createSession(hash, 1000);
    assert.equal(auth.validSession(id, 1000 + auth.SESSION_MS - 1), true);
    assert.equal(auth.validSession(id, 1000 + auth.SESSION_MS), false);

    for (let i = 0; i < auth.MAX_TRIES; i += 1) await login('guess');
    assert.equal((await login(changed)).status, 429);

    // Without WEB_TMUX_ALLOW, an address outside the tailnet gets no connection at all.
    await stop(child);
    child = boot(serverPort, { ...env, WEB_TMUX_ALLOW: '' });
    await waitReady(child);
    if (!address.startsWith('100.')) assert.equal(await reachable(), false);
    assert.ok((await client(serverPort)).cookie);
  } finally {
    await stop(child);
    wipe(serverPort);
    fs.rmSync(auth.authPath(), { force: true });
    fs.rmSync(path.join(process.env.WEB_TMUX_CONFIG_DIR, 'remote.json'), { force: true });
    fs.rmSync(stubDir, { recursive: true, force: true });
  }
}

(async () => {
  try {
    await hookScriptCheck();
    await hookFilesCheck();
    await leaderCheck();
    await usageCheck();
    await settingsCheck();
    await migrationCheck();
    await corruptStateCheck();
    await mainCheck();
    await lanCheck();
    console.log('ok');
  } finally {
    fs.rmSync(process.env.WEB_TMUX_STATE_DIR, { recursive: true, force: true });
    fs.rmSync(process.env.WEB_TMUX_CONFIG_DIR, { recursive: true, force: true });
    fs.rmSync(hookHome, { recursive: true, force: true });
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
