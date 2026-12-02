'use strict';

const crypto = require('crypto');
const http = require('http');
const os = require('os');
const { parse } = require('url');
const { WebSocketServer } = require('ws');
const pty = require('node-pty');
const termux = require('./src/lib/termux');
const { handleApi } = require('./src/lib/api');
const auth = require('./src/lib/auth');
const remote = require('./src/lib/remote');
const { connectionFilter } = require('./src/lib/network');

const LOCAL_HOST = '127.0.0.1';
const REVOKE_MS = 2000; // how soon an open terminal closes after its login stops being valid

module.exports = {
  allow: termux.allow,
  pushChunk: termux.pushChunk,
  cookieToken: termux.cookieToken,
  sameToken: termux.sameToken,
  MAX_BUFFER: termux.MAX_BUFFER,
  runtimePaths: termux.runtimePaths,
};

// Starts a `tmux attach` client in a pty for the session, feeding its output to the viewers.
function attach(session, size) {
  const attached = pty.spawn('tmux', ['-S', termux.socketPath(), 'attach', '-t', session.id], {
    name: 'xterm-256color',
    cols: size ? size.cols : 80,
    rows: size ? size.rows : 24,
    cwd: os.homedir(),
    env: termux.tmuxEnv(),
  });
  session.pty = attached;
  attached.onData((data) => {
    if (session.dead) return;
    const buf = Buffer.from(data);
    for (const client of session.clients) {
      if (client.readyState === 1) client.send(buf);
    }
  });
  attached.onExit(() => {
    if (session.pty === attached) session.pty = null;
    if (session.dead || attached.detaching) return;
    // A Ctrl+C typed before tmux puts its terminal in raw mode becomes SIGINT and kills the attach
    // client, not the session. If the session is still there, attach again instead of ending it.
    if (session.clients.size && termux.sessionAlive(session.id) && (attached.retries || 0) < 3) {
      const again = attach(session, { cols: attached.cols, rows: attached.rows });
      again.retries = (attached.retries || 0) + 1;
      return;
    }
    termux.endSession(session);
  });
  return attached;
}

function bindClient(session, ws) {
  // One viewer per session: the newest takes it, and the old one is told why before it closes.
  for (const old of session.clients) {
    if (old.readyState === 1) old.send(JSON.stringify({ t: 'taken' }));
    old.close(4001, 'opened elsewhere');
  }
  session.clients.clear();
  termux.detach(session);
  session.clients.add(ws);
  termux.hideStatus(session.id); // sessions made before the status line was turned off
  const snap = termux.capture(session.id);
  if (snap) ws.send(snap);
  attach(session);
  ws.on('message', (data, isBinary) => {
    if (session.dead) return;
    try {
      if (isBinary) {
        const text = Buffer.from(data).toString('utf8');
        if (session.pty) session.pty.write(text);
        termux.noteInput(session, text);
        return;
      }
      const msg = JSON.parse(data.toString('utf8'));
      if (msg.t !== 'resize') return;
      const cols = termux.clamp(msg.cols, 2, 500);
      const rows = termux.clamp(msg.rows, 1, 200);
      if (cols && rows && session.pty) session.pty.resize(cols, rows);
    } catch (_) { /* ignore bad frames; do not log them */ }
  });
  ws.on('close', () => {
    session.clients.delete(ws);
    if (!session.dead && session.clients.size === 0) termux.detach(session);
  });
}

function main() {
  const port = Number(process.env.PORT) || 8787;
  process.env.PORT = String(port);
  // 0.0.0.0 lets other devices on the network connect, after logging in.
  const host = process.env.WEB_TMUX_HOST || LOCAL_HOST;
  if (host !== LOCAL_HOST && !auth.hasPassword()) {
    console.error(`webtmux: set a password before listening on ${host}: scripts/set-password.sh`);
    process.exit(1);
  }
  let permitted;
  try {
    permitted = connectionFilter(process.env.WEB_TMUX_ALLOW);
  } catch (err) {
    console.error(`webtmux: ${err.message}`);
    process.exit(1);
  }
  process.env.WEB_TMUX_TOKEN = crypto.randomBytes(32).toString('hex');
  process.env.NEXT_TELEMETRY_DISABLED = '1';
  termux.boot(port);

  const next = require('next');
  const dev = process.env.NODE_ENV !== 'production';
  const app = next({ dev, hostname: LOCAL_HOST, port });
  const handle = app.getRequestHandler();

  app.prepare().then(() => {
    const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
    // /api and /ws stay here. Next route handlers are bundled apart from this process, so they would not see these tmux sessions.
    const server = http.createServer(async (req, res) => {
      const pathname = (req.url || '/').split('?')[0];
      // The login page has no cookie yet, and the tab still needs its icon.
      if (req.method === 'GET' && (pathname === '/favicon.ico' || pathname === '/favicon.svg')) {
        handle(req, res, parse(req.url, true));
        return;
      }
      const local = termux.isLoopback(req);
      const token = process.env.WEB_TMUX_TOKEN;
      if (!local && await auth.handleRemote(req, res, termux.allow(req, port, token))) return;
      if (await handleApi(req, res)) return;
      if (!termux.allow(req, port, process.env.WEB_TMUX_TOKEN)) {
        res.writeHead(403, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
        res.end(JSON.stringify({ error: 'forbidden' }));
        return;
      }
      if (local && req.method === 'GET' && pathname === '/') {
        res.setHeader('Set-Cookie', `termux=${process.env.WEB_TMUX_TOKEN}; HttpOnly; SameSite=Strict; Path=/`);
      }
      handle(req, res, parse(req.url, true));
    });

    const nextUpgrade = typeof app.getUpgradeHandler === 'function' ? app.getUpgradeHandler() : null;
    server.on('upgrade', (req, socket, head) => {
      const pathname = (req.url || '/').split('?')[0];
      if (pathname !== '/ws') {
        // Next's own sockets (dev hot reload) check no cookie, so they stay local.
        if (nextUpgrade && termux.isLoopback(req)) nextUpgrade(req, socket, head);
        else socket.destroy();
        return;
      }
      if (!termux.allow(req, port, process.env.WEB_TMUX_TOKEN)) {
        socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
      const id = new URL(req.url, `http://${LOCAL_HOST}`).searchParams.get('id');
      const session = termux.getSession(id);
      if (!session) {
        socket.destroy();
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        if (!termux.isLoopback(req)) ws.login = termux.cookieToken(req.headers.cookie);
        bindClient(session, ws);
      });
    });

    // A password change or an expired login also ends terminals that are already open.
    setInterval(() => {
      for (const ws of wss.clients) {
        if (ws.login !== undefined && !auth.validSession(ws.login)) ws.terminate();
      }
    }, REVOKE_MS).unref();

    const stop = () => {
      termux.detachAll();
      process.exit(0);
    };
    process.on('SIGTERM', stop);
    process.on('SIGINT', stop);

    const sockets = new Set();
    server.on('connection', (socket) => {
      if (!permitted(socket)) {
        socket.destroy();
        return;
      }
      sockets.add(socket);
      socket.on('close', () => sockets.delete(socket));
    });
    // Next logs uncaught errors and carries on, which would leave a server that listens nowhere.
    // Exiting lets systemd start it again.
    server.on('error', (err) => {
      console.error(`webtmux: ${err.message}`);
      process.exit(1);
    });
    let address = remote.listenAddress(host);
    const listen = () => server.listen(port, address, () => {
      console.log(`webtmux http://${address}:${port}`);
    });
    remote.configure({
      host,
      apply(next, { logout = false } = {}) {
        if (logout) auth.revokeSessions(); // other devices have to log in again
        const moved = next !== address;
        address = next;
        if (moved) server.close(); // stops listening at once; open connections are handled below
        if (logout) {
          for (const socket of sockets) {
            if (!termux.isLoopback({ socket })) socket.destroy();
          }
        }
        if (moved) listen();
      },
    });
    listen();
  });
}

if (require.main === module) main();
