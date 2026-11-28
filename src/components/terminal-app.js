'use client';

import { useEffect, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import AppSidebar from './app-sidebar';
import TerminalArea from './terminal-area';
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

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

const json = (body) => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

export default function TerminalApp() {
  const [state, setState] = useState({ groups: [], sessions: [] });
  const [current, setCurrent] = useState(null);
  const [note, setNote] = useState('');
  const [removing, setRemoving] = useState(null);
  const [termName, setTermName] = useState('');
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

  // Runs an action and shows its error in the header instead of failing silently.
  const run = (fn) => async (...args) => {
    setNote('');
    try { await fn(...args); } catch (err) { setNote(err.message); }
  };

  useEffect(() => { load().catch((err) => setNote(err.message)); }, []);

  const group = state.groups.find((g) => g.id === current) || null;
  const removingSessions = removing ? state.sessions.filter((s) => s.groupId === removing.id) : [];

  const addGroup = run(async () => {
    const created = await api('/api/groups', json({}));
    await load(created.id);
  });

  const addTerminal = run(async () => {
    await api('/api/sessions', json({ groupId: currentRef.current, name: termName }));
    setTermName('');
    await load(currentRef.current);
  });

  const confirmRemove = run(async () => {
    const g = removing;
    setRemoving(null);
    await api(`/api/groups/${g.id}`, { method: 'DELETE' });
    await load(currentRef.current === g.id ? null : currentRef.current);
  });

  return (
    <SidebarProvider className="h-svh">
      <AppSidebar
        groups={state.groups}
        sessions={state.sessions}
        current={current}
        onSelect={setCurrent}
        onAdd={addGroup}
        onRemove={setRemoving}
      />
      <SidebarInset className="min-h-0 min-w-0 overflow-hidden">
        <header className="flex h-11 shrink-0 items-center gap-2 border-b px-2">
          <SidebarTrigger className="text-muted-foreground" />
          <div className="mx-1 h-4 w-px bg-border" />
          <h1 className="truncate text-sm font-semibold">{group ? group.name : 'No group'}</h1>
          {note && <p className="truncate text-xs text-destructive" role="alert">{note}</p>}
          {group && (
            <form
              className="ml-auto flex items-center gap-1.5"
              onSubmit={(ev) => { ev.preventDefault(); addTerminal(); }}
            >
              <Input
                value={termName}
                onChange={(ev) => setTermName(ev.target.value)}
                placeholder="Name (optional)"
                aria-label="Terminal name"
                autoComplete="off"
                maxLength={40}
                className="h-7 w-40 text-xs"
              />
              <Button type="submit" size="sm" className="h-7 gap-1 px-2.5 text-xs">
                <Plus className="size-3.5" />
                Terminal
              </Button>
            </form>
          )}
        </header>
        <TerminalArea
          group={group}
          sessions={state.sessions}
          onAddGroup={addGroup}
          onAddTerminal={addTerminal}
          onClose={run(async (session) => {
            await api(`/api/sessions/${session.id}`, { method: 'DELETE' });
            setState((s) => ({ ...s, sessions: s.sessions.filter((x) => x.id !== session.id) }));
          })}
          onExit={(session) => {
            setState((s) => ({ ...s, sessions: s.sessions.filter((x) => x.id !== session.id) }));
          }}
        />
      </SidebarInset>

      <AlertDialog open={!!removing} onOpenChange={(open) => { if (!open) setRemoving(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {removing?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              {removingSessions.length
                ? 'These terminals will be closed, and anything running in them stops:'
                : 'This group has no terminals.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {removingSessions.length > 0 && (
            <ul className="max-h-40 overflow-auto rounded-md border bg-muted/40 px-3 py-2 font-mono text-xs">
              {removingSessions.map((s) => <li key={s.id} className="truncate py-0.5">{s.title ?? s.name}</li>)}
            </ul>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={confirmRemove}>Delete group</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SidebarProvider>
  );
}
