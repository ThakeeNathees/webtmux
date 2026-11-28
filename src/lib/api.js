'use strict';

const termux = require('./termux');
const settings = require('./settings');
const usage = require('./usage');
const hooks = require('./hooks');
const github = require('./github');

const SMALL_BODY = 4 * 1024;
const LAYOUT_BODY = termux.MAX_LAYOUT_BYTES + 1024;

function send(res, status, body) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(body ? JSON.stringify(body) : '');
}

function readBody(req, limit = SMALL_BODY) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        const err = new Error('too large');
        err.status = 413;
        reject(err);
        // Drain the rest without keeping it, so the 413 response still reaches the client.
        req.removeAllListeners('data');
        req.resume();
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

// Routes: [method, pattern, handler(params, req)]. Handlers return { status, body }.
const routes = [
  ['GET', /^\/api\/state$/, () => ({
    status: 200,
    body: { ...termux.snapshot(), settings: settings.getSettings(), usage: usage.usageSnapshot() },
  })],
  ['GET', /^\/api\/usage$/, () => ({ status: 200, body: usage.usageSnapshot() })],
  ['GET', /^\/api\/settings$/, () => ({ status: 200, body: { settings: settings.getSettings(), defaults: settings.DEFAULTS } })],
  ['PATCH', /^\/api\/settings$/, async (_p, req) => settings.updateSettings(await readBody(req))],
  ['POST', /^\/api\/groups$/, async (_p, req) => {
    const body = await readBody(req);
    return termux.createGroup(body.name, { dir: body.dir, terminal: body.terminal });
  }],
  ['PUT', /^\/api\/groups\/order$/, async (_p, req) => termux.setGroupOrder((await readBody(req)).ids)],
  ['PATCH', /^\/api\/groups\/([a-f0-9]{16})$/, async ([id], req) => termux.updateGroup(id, await readBody(req))],
  ['DELETE', /^\/api\/groups\/([a-f0-9]{16})$/, ([id]) => termux.deleteGroup(id)],
  ['PUT', /^\/api\/groups\/([a-f0-9]{16})\/layout$/, async ([id], req) => {
    const body = await readBody(req, LAYOUT_BODY);
    return termux.setLayout(id, body.layout === undefined ? undefined : body.layout);
  }],
  ['GET', /^\/api\/groups\/([a-f0-9]{16})\/running$/, ([id]) => termux.groupRunning(id)],
  ['POST', /^\/api\/sessions$/, async (_p, req) => {
    const body = await readBody(req);
    return termux.createSession(body.groupId, body.name);
  }],
  ['PATCH', /^\/api\/sessions\/([a-f0-9]{16})$/, async ([id], req) => termux.updateSession(id, await readBody(req))],
  ['DELETE', /^\/api\/sessions\/([a-f0-9]{16})$/, ([id]) => termux.deleteSession(id)],
  ['GET', /^\/api\/sessions\/([a-f0-9]{16})\/running$/, ([id]) => termux.sessionRunning(id)],
  ['POST', /^\/api\/sessions\/([a-f0-9]{16})\/ack$/, ([id]) => termux.ackSession(id)],
  ['GET', /^\/api\/hooks$/, () => ({ status: 200, body: { agents: hooks.status(termux.lastHookEvents()) } })],
  ['GET', /^\/api\/hooks\/(claude|cursor)\/preview$/, ([agent], req) => {
    const action = new URL(req.url, 'http://x').searchParams.get('action') === 'remove' ? 'remove' : 'install';
    return hooks.preview(agent, action);
  }],
  ['POST', /^\/api\/hooks\/(claude|cursor)\/install$/, ([agent]) => hooks.install(agent)],
  ['POST', /^\/api\/hooks\/(claude|cursor)\/remove$/, ([agent]) => hooks.remove(agent)],
  ['GET', /^\/api\/github\/status$/, async () => ({ status: 200, body: await github.status() })],
  ['GET', /^\/api\/github\/issues$/, async (_p, req) => {
    const q = new URL(req.url, 'http://x').searchParams;
    return github.issues(settings.getSettings().repos, q.get('repo'), q.get('search'));
  }],
  // A group to work on an issue: named from it, starting in the repo's directory. Opens the existing
  // group if the issue already has one.
  ['POST', /^\/api\/github\/issue-group$/, async (_p, req) => {
    const body = await readBody(req);
    const entry = github.findRepo(settings.getSettings().repos, body.repo);
    const number = Number(body.number);
    if (!entry) return { status: 404, body: { error: 'add this repository in Settings first' } };
    if (!Number.isInteger(number) || number < 1) return { status: 400, body: { error: 'bad issue number' } };
    const existing = termux.groupForIssue(entry.repo, number);
    if (existing) return { status: 200, body: { ...existing, existing: true } };
    const found = await github.issueTitle(entry.repo, number);
    if (found.error) return { status: found.status, body: { error: found.error } };
    const result = termux.createGroup(github.groupNameFor(number, found.issue.title), {
      dir: entry.dir, issue: { repo: entry.repo, number, url: found.issue.url },
    });
    if (result.status === 201) result.body.existing = false;
    return result;
  }],
];

async function handleApi(req, res) {
  const pathname = (req.url || '/').split('?')[0];
  if (!pathname.startsWith('/api')) return false;
  const port = Number(process.env.PORT) || 8787;
  const token = process.env.WEB_TMUX_TOKEN;
  const host = req.headers.host || '';
  const origin = req.headers.origin || '';
  const localHost = host === `127.0.0.1:${port}` || host === `localhost:${port}`;
  const localOrigin = origin === `http://127.0.0.1:${port}` || origin === `http://localhost:${port}`;
  // A restarted server mints a new token. The open tab still holds the old cookie, so refresh it here.
  if (localHost && (!origin || localOrigin)) {
    res.setHeader('Set-Cookie', `termux=${token}; HttpOnly; SameSite=Strict; Path=/`);
  }
  if (!termux.allow(req, port, token)) {
    send(res, 403, { error: 'forbidden' });
    return true;
  }
  try {
    let pathMatched = false;
    for (const [method, pattern, handler] of routes) {
      const m = pathname.match(pattern);
      if (!m) continue;
      pathMatched = true;
      if (method !== req.method) continue;
      const result = await handler(m.slice(1), req);
      send(res, result.status, result.body);
      return true;
    }
    send(res, pathMatched ? 405 : 404, { error: pathMatched ? 'method not allowed' : 'not found' });
  } catch (err) {
    if (!res.headersSent) send(res, err.status || 400, { error: err.status === 413 ? 'too large' : 'bad request' });
  }
  return true;
}

module.exports = { handleApi };
