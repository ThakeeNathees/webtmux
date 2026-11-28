'use client';

import { useEffect, useRef, useState } from 'react';
import GroupRail from './group-rail';
import TerminalGrid from './terminal-grid';

async function api(path, opts, retry) {
  const res = await fetch(path, opts);
  if (res.status === 403 && !retry) {
    await res.body?.cancel();
    return api(path, opts, true);
  }
  if (res.status === 204) return null;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || 'request failed');
  return body;
}

export default function TerminalApp() {
  const [state, setState] = useState({ groups: [], sessions: [] });
  const [current, setCurrent] = useState(null);
  const [note, setNote] = useState('');
  const currentRef = useRef(null);
  const loadGen = useRef(0);
  currentRef.current = current;

  async function load(prefer) {
    const gen = ++loadGen.current;
    const data = await api('/api/state');
    if (gen !== loadGen.current) return;
    const id = prefer === undefined ? currentRef.current : prefer;
    const next = id && data.groups.some((g) => g.id === id) ? id : (data.groups[0] ? data.groups[0].id : null);
    currentRef.current = next;
    setState(data);
    setCurrent(next);
  }

  useEffect(() => { load().catch((err) => setNote(err.message)); }, []);

  const group = state.groups.find((g) => g.id === current) || null;

  return (
    <>
      <aside id="rail">
        <button type="button" id="add-group" onClick={async () => {
          setNote('');
          try {
            const created = await api('/api/groups', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: '{}',
            });
            await load(created.id);
          } catch (err) {
            setNote(err.message);
          }
        }}>Add group</button>
        {note ? <p className="note">{note}</p> : null}
        <GroupRail
          groups={state.groups}
          current={current}
          onSelect={setCurrent}
          onRemove={async (g) => {
            if (!confirm(`Close every terminal in ${g.name}?`)) return;
            await api(`/api/groups/${g.id}`, { method: 'DELETE' });
            await load(currentRef.current === g.id ? null : currentRef.current);
          }}
        />
      </aside>
      <main>
        <header id="bar">
          <h1 id="title">{group ? group.name : 'No group'}</h1>
          <form id="add-term" hidden={!group} onSubmit={async (ev) => {
            ev.preventDefault();
            const input = ev.target.elements.name;
            await api('/api/sessions', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ groupId: currentRef.current, name: input.value }),
            });
            input.value = '';
            await load(currentRef.current);
          }}>
            <input name="name" placeholder="Terminal name" autoComplete="off" maxLength={40} />
            <button type="submit">Add terminal</button>
          </form>
        </header>
        <TerminalGrid
          group={group}
          sessions={state.sessions}
          onClose={async (session) => {
            await api(`/api/sessions/${session.id}`, { method: 'DELETE' });
            setState((s) => ({ ...s, sessions: s.sessions.filter((x) => x.id !== session.id) }));
          }}
          onExit={(session) => {
            setState((s) => ({ ...s, sessions: s.sessions.filter((x) => x.id !== session.id) }));
          }}
        />
      </main>
    </>
  );
}
