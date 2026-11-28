'use strict';

const { allow, snapshot, createGroup, deleteGroup, createSession, deleteSession } = require('./termux');

function send(res, status, body) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(body ? JSON.stringify(body) : '');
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

async function handleApi(req, res) {
  const pathname = (req.url || '/').split('?')[0];
  if (!pathname.startsWith('/api')) return false;
  const port = Number(process.env.PORT) || 8787;
  const token = process.env.TERMUX_TOKEN;
  const host = req.headers.host || '';
  const origin = req.headers.origin || '';
  const localHost = host === `127.0.0.1:${port}` || host === `localhost:${port}`;
  const localOrigin = origin === `http://127.0.0.1:${port}` || origin === `http://localhost:${port}`;
  // A restarted server mints a new token. The open tab still holds the old cookie, so refresh it here.
  if (localHost && (!origin || localOrigin)) {
    res.setHeader('Set-Cookie', `termux=${token}; HttpOnly; SameSite=Strict; Path=/`);
  }
  if (!allow(req, port, token)) {
    send(res, 403, { error: 'forbidden' });
    return true;
  }
  try {
    if (req.method === 'GET' && pathname === '/api/state') {
      send(res, 200, snapshot());
      return true;
    }
    if (req.method === 'POST' && pathname === '/api/groups') {
      const body = await readBody(req);
      const result = createGroup(body.name);
      send(res, result.status, result.body);
      return true;
    }
    if (req.method === 'DELETE' && pathname.startsWith('/api/groups/')) {
      const result = deleteGroup(pathname.slice('/api/groups/'.length));
      send(res, result.status, result.body);
      return true;
    }
    if (req.method === 'POST' && pathname === '/api/sessions') {
      const body = await readBody(req);
      const result = createSession(body.groupId, body.name);
      send(res, result.status, result.body);
      return true;
    }
    if (req.method === 'DELETE' && pathname.startsWith('/api/sessions/')) {
      const result = deleteSession(pathname.slice('/api/sessions/'.length));
      send(res, result.status, result.body);
      return true;
    }
    send(res, 404, { error: 'not found' });
  } catch (_) {
    if (!res.headersSent) send(res, 400, { error: 'bad request' });
  }
  return true;
}

module.exports = { handleApi };
