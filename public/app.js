'use strict';

const rail = document.getElementById('groups');
const grid = document.getElementById('grid');
const title = document.getElementById('title');
const addTerm = document.getElementById('add-term');
let state = { groups: [], sessions: [] };
let current = null;
const open = new Map();

async function api(path, opts) {
  const res = await fetch(path, opts);
  if (res.status === 204) return null;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || 'request failed');
  return body;
}

function disposeAll() {
  for (const handle of open.values()) {
    handle.ro.disconnect();
    handle.ws.close();
    handle.term.dispose();
  }
  open.clear();
}

function render() {
  const group = state.groups.find((g) => g.id === current) || null;
  title.textContent = group ? group.name : 'No group';
  addTerm.hidden = !group;
  rail.replaceChildren();
  for (const g of state.groups) {
    const row = document.createElement('div');
    row.className = 'group';
    if (g.id === current) row.setAttribute('aria-current', 'true');
    const pick = document.createElement('button');
    pick.type = 'button';
    pick.className = 'pick';
    pick.textContent = g.name;
    pick.addEventListener('click', () => select(g.id));
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'x';
    close.textContent = '×';
    close.setAttribute('aria-label', `Remove ${g.name}`);
    close.addEventListener('click', async () => {
      if (!confirm(`Close every terminal in ${g.name}?`)) return;
      await api(`/api/groups/${g.id}`, { method: 'DELETE' });
      if (current === g.id) current = null;
      await load();
    });
    row.append(pick, close);
    rail.append(row);
  }
}

function select(id) {
  if (current === id) return;
  current = id;
  disposeAll();
  render();
  paint();
}

function paint() {
  grid.replaceChildren();
  const panes = state.sessions.filter((s) => s.groupId === current);
  if (!current) {
    const p = document.createElement('p');
    p.className = 'empty';
    p.textContent = 'Add a group, then add terminals into it.';
    grid.append(p);
    return;
  }
  if (!panes.length) {
    const p = document.createElement('p');
    p.className = 'empty';
    p.textContent = 'This group has no terminals yet.';
    grid.append(p);
    return;
  }
  for (const session of panes) grid.append(mount(session));
}

function mount(session) {
  const pane = document.createElement('section');
  pane.className = 'pane';
  const header = document.createElement('header');
  const name = document.createElement('span');
  name.textContent = session.name;
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = 'Close';
  close.addEventListener('click', async () => {
    await api(`/api/sessions/${session.id}`, { method: 'DELETE' });
    state.sessions = state.sessions.filter((s) => s.id !== session.id);
    disposeAll();
    paint();
  });
  header.append(name, close);
  const screen = document.createElement('div');
  screen.className = 'screen';
  pane.append(header, screen);

  const term = new Terminal({
    cursorBlink: true,
    fontFamily: '"DejaVu Sans Mono", ui-monospace, monospace',
    fontSize: 14,
    theme: {
      background: '#0e1014',
      foreground: '#d7dbe2',
      cursor: '#d7dbe2',
      selectionBackground: '#3a4a5c',
    },
  });
  const fit = new FitAddon.FitAddon();
  term.loadAddon(fit);
  term.open(screen);
  fit.fit();

  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${proto}//${location.host}/ws?id=${session.id}`);
  ws.binaryType = 'arraybuffer';
  const sendSize = () => {
    if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'resize', cols: term.cols, rows: term.rows }));
  };
  ws.addEventListener('open', () => { fit.fit(); sendSize(); });
  ws.addEventListener('message', (ev) => {
    if (typeof ev.data === 'string') {
      const msg = JSON.parse(ev.data);
      if (msg.t === 'exit') name.textContent = `${session.name} (exited)`;
      return;
    }
    term.write(new Uint8Array(ev.data));
  });
  term.onData((data) => {
    if (ws.readyState === 1) ws.send(new TextEncoder().encode(data));
  });
  term.onResize(sendSize);
  const ro = new ResizeObserver(() => fit.fit());
  ro.observe(screen);
  open.set(session.id, { term, ws, ro });
  return pane;
}

async function load() {
  disposeAll();
  state = await api('/api/state');
  if (!state.groups.some((g) => g.id === current)) current = state.groups[0] ? state.groups[0].id : null;
  render();
  paint();
}

document.getElementById('add-group').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const input = ev.target.elements.name;
  const group = await api('/api/groups', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: input.value }),
  });
  input.value = '';
  current = group.id;
  await load();
});

addTerm.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const input = ev.target.elements.name;
  await api('/api/sessions', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ groupId: current, name: input.value }),
  });
  input.value = '';
  await load();
});

load();
