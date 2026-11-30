'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Columns2, LayoutDashboard, Loader2, Plus, Rows2, Settings as SettingsIcon, SunMoon, X as XIcon } from 'lucide-react';
import AppSidebar from './app-sidebar';
import TerminalArea from './terminal-area';
import InlineEdit from './inline-edit';
import SettingsPage from './settings-page';
import DashboardPage from './dashboard-page';
import CommandPalette from './command-palette';
import KeyHints from './key-hints';
import MobileApp from './mobile-app';
import { usePhone } from '@/hooks/use-phone';
import keyDefaults from '@/lib/key-defaults';
import { createLeader } from '@/lib/keys.mjs';
import { focusDirection, moveDirection } from '@/lib/dock-nav';

// Where the New terminal command puts the next window. A new group's first window skips this.
function newPlacement(prefs) {
  if (prefs?.newTerminalPlacement === 'floating') return 'floating';
  if (prefs?.newTerminalPlacement === 'tab') return 'within';
  return 'right';
}
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

async function api(path, opts, retry) {
  const res = await fetch(path, opts);
  if (res.status === 403 && !retry) {
    await res.body?.cancel();
    return api(path, opts, true);
  }
  // Another device after a server restart: its cookie is stale, so log in again.
  if (res.status === 401) window.location.assign('/login');
  if (res.status === 204) return null;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || 'request failed');
  return body;
}

const send = (method, body) => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

const POLL_MS = 3000;
const POLL_BUSY_MS = 1200; // while an agent is working or waiting, so its status shows quickly
const LAYOUT_SAVE_MS = 600;

// "vim, sleep (stopped)" from [{command}, …]
const listCommands = (running) => [...new Set(running.map((p) => p.command))].join(', ');

export default function TerminalApp() {
  const [state, setState] = useState({ groups: [], sessions: [] });
  const [current, setCurrent] = useState(null);
  const [note, setNote] = useState('');
  const [editing, setEditing] = useState(null); // group id (sidebar) or `header:<id>` being renamed
  const [removing, setRemoving] = useState(null); // { group, sessions | null while checking }
  const [closing, setClosing] = useState(null); // { session, running }
  const [dirFor, setDirFor] = useState(null); // { group, value, error }
  const [view, setView] = useState('terminals'); // 'terminals' | 'dashboard' | 'settings'
  const [defaults, setDefaults] = useState(null);
  const currentRef = useRef(null);
  const loadGen = useRef(0);
  const layoutTimers = useRef(new Map());
  const dockApi = useRef(null); // Dockview API of the group on screen
  const dockHooks = useRef(new WeakSet()); // each dock gets one active-panel listener
  const placementRef = useRef(null); // next new terminal: 'right' | 'below' | 'within' | 'floating'
  const actionsRef = useRef({});
  const prefsRef = useRef(null);
  const pendingFocus = useRef(null); // window to activate once its group's dock is ready
  const [leaderState, setLeaderState] = useState('idle');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [activeId, setActiveId] = useState(null); // focused window in the group on screen
  const phone = usePhone();
  const [visible, setVisible] = useState(true);
  const acking = useRef(new Set());
  const busyRef = useRef(false);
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

  // Titles follow the running command and agents report status, so refresh state while the page is
  // visible: faster while any agent is working or waiting.
  useEffect(() => {
    let timer;
    const tick = () => {
      if (!document.hidden) load().catch(() => {});
      timer = setTimeout(tick, busyRef.current ? POLL_BUSY_MS : POLL_MS);
    };
    const onVisible = () => {
      setVisible(!document.hidden);
      if (!document.hidden) load().catch(() => {});
    };
    timer = setTimeout(tick, POLL_MS);
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, []);
  busyRef.current = state.sessions.some((s) => s.status?.state === 'working' || s.status?.state === 'needs');

  // Done and Error clear when the window is focused. They are not raised for the focused window while
  // the page is visible; if the page was hidden they stay until the owner comes back.
  useEffect(() => {
    if (!visible || view !== 'terminals' || !activeId) return;
    const s = state.sessions.find((x) => x.id === activeId && x.groupId === current);
    const st = s?.status?.state;
    if ((st !== 'done' && st !== 'error') || acking.current.has(s.id)) return;
    acking.current.add(s.id);
    setState((prev) => ({
      ...prev,
      sessions: prev.sessions.map((x) => (x.id === s.id ? { ...x, status: { ...x.status, state: 'idle' } } : x)),
    }));
    api(`/api/sessions/${s.id}/ack`, { method: 'POST' })
      .catch(() => {})
      .finally(() => acking.current.delete(s.id));
  }, [state.sessions, activeId, current, visible, view]);

  const group = state.groups.find((g) => g.id === current) || null;
  const prefs = state.settings;
  // Same object between polls unless a value changed, so terminals don't re-apply options needlessly.
  const terminalOptions = useMemo(
    () => (prefs ? {
      fontSize: prefs.fontSize, cursorStyle: prefs.cursorStyle, cursorBlink: prefs.cursorBlink, theme: prefs.theme,
    } : undefined),
    [prefs?.fontSize, prefs?.cursorStyle, prefs?.cursorBlink, prefs?.theme], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const dockSettings = useMemo(
    () => (prefs ? {
      newTerminalPlacement: prefs.newTerminalPlacement,
      floatingWidth: prefs.floatingWidth,
      floatingHeight: prefs.floatingHeight,
    } : undefined),
    [prefs?.newTerminalPlacement, prefs?.floatingWidth, prefs?.floatingHeight],
  );

  // The theme is a token set chosen by <html data-theme>; the server renders the saved one first.
  useEffect(() => {
    if (prefs?.theme && document.documentElement.dataset.theme !== prefs.theme) {
      document.documentElement.dataset.theme = prefs.theme;
    }
  }, [prefs?.theme]);

  prefsRef.current = prefs;

  // Leader key actions. Kept in a ref so the one key listener always sees the latest state.
  actionsRef.current = {
    focusLeft: () => dockApi.current && focusDirection(dockApi.current, 'left'),
    focusDown: () => dockApi.current && focusDirection(dockApi.current, 'down'),
    focusUp: () => dockApi.current && focusDirection(dockApi.current, 'up'),
    focusRight: () => dockApi.current && focusDirection(dockApi.current, 'right'),
    moveLeft: () => dockApi.current && moveDirection(dockApi.current, 'left'),
    moveDown: () => dockApi.current && moveDirection(dockApi.current, 'down'),
    moveUp: () => dockApi.current && moveDirection(dockApi.current, 'up'),
    moveRight: () => dockApi.current && moveDirection(dockApi.current, 'right'),
    ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [`group${n}`, () => {
      const g = state.groups[n - 1];
      if (g) { setEditing(null); setView('terminals'); setCurrent(g.id); }
    }])),
    newTerminal: () => {
      if (group) {
        placementRef.current = newPlacement(prefsRef.current);
        addTerminal();
      }
    },
    splitRight: () => { if (group) { placementRef.current = 'right'; addTerminal(); } },
    splitBelow: () => { if (group) { placementRef.current = 'below'; addTerminal(); } },
    close: () => {
      const id = dockApi.current?.activePanel?.id;
      const session = state.sessions.find((s) => s.id === id);
      if (session) requestClose(session);
    },
    palette: () => setPaletteOpen(true),
  };

  // One listener in the capture phase sees every key before the terminal does. It stops only the
  // leader and the one key after it; everything else reaches the terminal untouched.
  useEffect(() => {
    const leader = createLeader({
      config: () => {
        const p = prefsRef.current;
        // The key hint popup stays until a key or Esc, so the leader has no timeout while hints are on.
        const hints = !p || p.keyHints !== false;
        return { leader: p?.leader, bindings: p?.bindings, repeat: p?.focusRepeat, timeout: hints ? false : undefined };
      },
      onAction: (action) => {
        // The dock may be gone (empty group, Settings open); a failed action must not break typing.
        try { actionsRef.current[action]?.(); } catch (err) { console.warn('webtmux: leader action failed', action, err); }
      },
      onState: (st) => {
        if (st === 'idle') delete document.documentElement.dataset.leader;
        else document.documentElement.dataset.leader = st;
        setLeaderState(st);
      },
    });
    const onKey = (e) => {
      // The shortcut editor records keys itself; the leader must not react meanwhile.
      if (e.target && e.target.closest && e.target.closest('[data-key-recorder]')) return;
      if (leader.handle(e) === 'consume') {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const openDashboard = () => { setEditing(null); setView('dashboard'); };

  // The dashboard shows the result or the error itself.
  const changeRemote = async (on) => {
    const res = await api('/api/remote', send('POST', { on }));
    if (!res?.pending) await load();
    return res;
  };

  const changeAwake = async (on) => {
    const res = await api('/api/awake', send('POST', { on }));
    await load();
    return res;
  };

  const openSettings = run(async () => {
    setEditing(null);
    setView('settings');
    if (!defaults) setDefaults((await api('/api/settings')).defaults);
  });

  // Saves settings; throws the server's message so the page can show it under the field.
  const changeSettings = async (patch) => {
    loadGen.current += 1;
    const res = await api('/api/settings', send('PATCH', patch));
    setState((st) => ({ ...st, settings: res.settings }));
  };

  const addGroup = run(async () => {
    const created = await api('/api/groups', send('POST', {}));
    await load(created.id);
    if (created.error) setNote(created.error);
  });

  // First-run screen: a named group, optionally with a start directory. Errors go back to the form.
  const createFirstGroup = async (name, dir) => {
    const created = await api('/api/groups', send('POST', { name, dir: dir || undefined }));
    await load(created.id);
    if (created.error) setNote(created.error);
  };

  // Palette: switch to a window's group and activate it once that group's dock is ready.
  const goToWindow = (session) => {
    setEditing(null);
    setView('terminals');
    if (session.groupId === currentRef.current && dockApi.current?.getPanel(session.id)) {
      dockApi.current.getPanel(session.id).api.setActive();
      return;
    }
    pendingFocus.current = session.id;
    setCurrent(session.groupId);
  };

  const shortcut = (action) => {
    const key = { ...keyDefaults.DEFAULT_BINDINGS, ...(prefs?.bindings || {}) }[action];
    return key ? `${keyDefaults.leaderLabel(prefs?.leader)}  ${key}` : undefined;
  };
  const paletteActions = [
    { id: 'new-group', label: 'New group', icon: <Plus />, run: addGroup },
    { id: 'new-tab', label: 'New terminal', keywords: ['tab', 'window', 'shell'], icon: <Plus />, shortcut: shortcut('newTerminal'), run: () => actionsRef.current.newTerminal(), hidden: !group },
    { id: 'split-right', label: 'New terminal to the right', keywords: ['split', 'vertical'], icon: <Columns2 />, shortcut: shortcut('splitRight'), run: () => actionsRef.current.splitRight(), hidden: !group },
    { id: 'split-below', label: 'New terminal below', keywords: ['split', 'horizontal'], icon: <Rows2 />, shortcut: shortcut('splitBelow'), run: () => actionsRef.current.splitBelow(), hidden: !group },
    { id: 'close', label: 'Close window', keywords: ['kill', 'quit'], icon: <XIcon />, shortcut: shortcut('close'), run: () => actionsRef.current.close(), hidden: !group },
    { id: 'theme', label: prefs?.theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme', icon: <SunMoon />, run: () => changeSettings({ theme: prefs?.theme === 'light' ? 'dark' : 'light' }).catch((e) => setNote(e.message)) },
    { id: 'dashboard', label: 'Dashboard', keywords: ['tailscale', 'network', 'vpn'], icon: <LayoutDashboard />, run: openDashboard },
    { id: 'settings', label: 'Settings', keywords: ['preferences', 'options', 'shortcuts', 'keys'], icon: <SettingsIcon />, run: openSettings },
  ];

  const addTerminal = run(async () => {
    if (!placementRef.current) {
      placementRef.current = newPlacement(prefsRef.current);
    }
    const made = await api('/api/sessions', send('POST', { groupId: currentRef.current }));
    await load(currentRef.current);
    if (made.notice) setNote(made.notice);
  });

  const renameGroup = run(async (g, name) => {
    loadGen.current += 1; // drop any poll already in flight, so it can't undo this
    setState((s) => ({ ...s, groups: s.groups.map((x) => (x.id === g.id ? { ...x, name } : x)) }));
    await api(`/api/groups/${g.id}`, send('PATCH', { name }));
    await load();
  });

  const renameSession = run(async (session, name) => {
    await api(`/api/sessions/${session.id}`, send('PATCH', { name }));
    await load();
  });

  const reorderGroups = run(async (ids) => {
    loadGen.current += 1;
    setState((s) => ({ ...s, groups: ids.map((id) => s.groups.find((g) => g.id === id)) }));
    await api('/api/groups/order', send('PUT', { ids }));
  });

  // Saves a group's arrangement once it settles; resizing fires layout changes continuously.
  const saveLayout = (groupId, layout) => {
    clearTimeout(layoutTimers.current.get(groupId));
    layoutTimers.current.set(groupId, setTimeout(() => {
      layoutTimers.current.delete(groupId);
      api(`/api/groups/${groupId}/layout`, send('PUT', { layout })).catch(() => {});
    }, LAYOUT_SAVE_MS));
  };

  // Close a window, or every window in one dock pane. Ask only when something is still running.
  const closeSession = async (session) => {
    await api(`/api/sessions/${session.id}`, { method: 'DELETE' });
    setState((s) => ({ ...s, sessions: s.sessions.filter((x) => x.id !== session.id) }));
  };
  const requestClose = run(async (session) => {
    const check = await api(`/api/sessions/${session.id}/running`);
    if (check.busy) setClosing({ sessions: [session], running: check.running });
    else await closeSession(session);
  });
  const requestCloseGroup = run(async (sessions) => {
    if (!sessions.length) return;
    const check = await api(`/api/groups/${sessions[0].groupId}/running`);
    const ids = new Set(sessions.map((s) => s.id));
    const running = (check.sessions || []).filter((s) => ids.has(s.id)).flatMap((s) => s.running);
    if (running.length) setClosing({ sessions, running });
    else for (const s of sessions) await closeSession(s);
  });

  const requestRemove = run(async (g) => {
    setRemoving({ group: g, sessions: null });
    const check = await api(`/api/groups/${g.id}/running`);
    setRemoving((r) => (r && r.group.id === g.id ? { group: g, sessions: check.sessions } : r));
  });

  const confirmRemove = run(async () => {
    const g = removing.group;
    setRemoving(null);
    await api(`/api/groups/${g.id}`, { method: 'DELETE' });
    await load(currentRef.current === g.id ? null : currentRef.current);
  });

  const saveDir = async () => {
    try {
      await api(`/api/groups/${dirFor.group.id}`, send('PATCH', { dir: dirFor.value.trim() || null }));
      setDirFor(null);
      await load();
    } catch (err) {
      setDirFor((d) => ({ ...d, error: err.message }));
    }
  };

  // Phone actions give back what they made, so the phone can open it.
  const phoneAddGroup = async () => {
    setNote('');
    try {
      const created = await api('/api/groups', send('POST', {}));
      await load(created.id);
      if (created.error) setNote(created.error);
      return created;
    } catch (err) { setNote(err.message); return null; }
  };
  const phoneAddTerminal = async (groupId) => {
    setNote('');
    try {
      const made = await api('/api/sessions', send('POST', { groupId }));
      await load(groupId);
      if (made.notice) setNote(made.notice);
      return made;
    } catch (err) { setNote(err.message); return null; }
  };
  const onExit = (session) => {
    setState((s) => ({ ...s, sessions: s.sessions.filter((x) => x.id !== session.id) }));
  };

  if (phone === null) return null;

  // Confirmations and forms that both layouts use.
  const dialogs = (
    <>
      {/* Close a window that still runs something. */}
      <AlertDialog open={!!closing} onOpenChange={(open) => { if (!open) setClosing(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {closing?.sessions?.length === 1
                ? `Close ${closing.sessions[0].title ?? closing.sessions[0].name}?`
                : 'Close these windows?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {closing && `Still running: ${listCommands(closing.running)}. Closing ${closing.sessions.length === 1 ? 'the window stops it' : 'these windows stops them'}.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={run(async () => {
                const sessions = closing.sessions;
                setClosing(null);
                for (const s of sessions) await closeSession(s);
              })}
            >
              {closing?.sessions?.length === 1 ? 'Close window' : 'Close windows'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete a group: lists its windows and what is still running in each. */}
      <AlertDialog open={!!removing} onOpenChange={(open) => { if (!open) setRemoving(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {removing?.group.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              {!removing?.sessions && 'Checking what is running…'}
              {removing?.sessions && (removing.sessions.length
                ? 'Its terminals will be closed:'
                : 'This group has no terminals.')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {!removing?.sessions && <Loader2 className="mx-auto size-4 animate-spin text-muted-foreground" />}
          {removing?.sessions?.length > 0 && (
            <ul className="max-h-48 overflow-auto rounded-md border bg-muted/40 px-3 py-2 text-xs">
              {removing.sessions.map((s) => (
                <li key={s.id} className="flex items-baseline justify-between gap-3 py-0.5">
                  <span className="truncate font-mono">{s.title}</span>
                  <span className={s.running.length ? 'shrink-0 text-amber-400' : 'shrink-0 text-muted-foreground'}>
                    {s.running.length ? `running ${listCommands(s.running)}` : 'idle'}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={!removing?.sessions} onClick={confirmRemove}>
              Delete group
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Start directory for a group's new terminals. */}
      <Dialog open={!!dirFor} onOpenChange={(open) => { if (!open) setDirFor(null); }}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={(e) => { e.preventDefault(); saveDir(); }} className="grid gap-4">
            <DialogHeader>
              <DialogTitle>Start directory</DialogTitle>
              <DialogDescription>
                New terminals in {dirFor?.group.name} start here. Leave empty to use your home directory.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-2">
              <Label htmlFor="group-dir">Directory</Label>
              <Input
                id="group-dir"
                value={dirFor?.value ?? ''}
                onChange={(e) => setDirFor((d) => ({ ...d, value: e.target.value, error: '' }))}
                placeholder="~/projects/app"
                className="font-mono text-xs"
                autoComplete="off"
                spellCheck={false}
              />
              {dirFor?.error && <p className="text-xs text-destructive">{dirFor.error}</p>}
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setDirFor(null)}>Cancel</Button>
              <Button type="submit">Save</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );

  if (phone) {
    return (
      <>
        <MobileApp
          onRemote={changeRemote}
        onAwake={changeAwake}
          state={state}
          note={note}
          options={terminalOptions}
          defaults={defaults}
          onLoadDefaults={run(async () => { if (!defaults) setDefaults((await api('/api/settings')).defaults); })}
          onChangeSettings={changeSettings}
          onViewing={(groupId, sessionId) => {
            if (groupId) { currentRef.current = groupId; setCurrent(groupId); }
            setActiveId(sessionId);
          }}
          onAddGroup={phoneAddGroup}
          onAddTerminal={phoneAddTerminal}
          onRenameGroup={renameGroup}
          onRenameSession={renameSession}
          onSetDir={(g) => setDirFor({ group: g, value: g.dir || '', error: '' })}
          onRemoveGroup={requestRemove}
          onCloseSession={requestClose}
          onExit={onExit}
        />
        {dialogs}
      </>
    );
  }

  return (
    <SidebarProvider className="h-svh">
      <AppSidebar
        groups={state.groups}
        sessions={state.sessions}
        current={current}
        editing={editing}
        onEdit={setEditing}
        onSelect={(id) => { setEditing(null); setView('terminals'); setCurrent(id); }}
        view={view}
        usage={state.usage}
        memoryThreshold={prefs?.memoryThreshold}
        onOpenDashboard={openDashboard}
        onOpenSettings={openSettings}
        onAdd={addGroup}
        onRename={renameGroup}
        onSetDir={(g) => setDirFor({ group: g, value: g.dir || '', error: '' })}
        onRemove={requestRemove}
        onReorder={reorderGroups}
      />
      <SidebarInset className="min-h-0 min-w-0 overflow-hidden">
        {view === 'dashboard' && (
          <>
            <header className="flex h-11 shrink-0 items-center gap-2 border-b px-2">
              <SidebarTrigger className="text-muted-foreground" />
              <div className="mx-1 h-4 w-px bg-border" />
              <h1 className="text-sm font-semibold">Dashboard</h1>
              {note && <p className="truncate text-xs text-destructive" role="alert">{note}</p>}
            </header>
            <DashboardPage tailscale={state.tailscale} remote={state.remote} onRemote={changeRemote} awake={state.awake} onAwake={changeAwake} />
          </>
        )}
        {view === 'settings' && (
          <>
            <header className="flex h-11 shrink-0 items-center gap-2 border-b px-2">
              <SidebarTrigger className="text-muted-foreground" />
              <div className="mx-1 h-4 w-px bg-border" />
              <h1 className="text-sm font-semibold">Settings</h1>
              {note && <p className="truncate text-xs text-destructive" role="alert">{note}</p>}
            </header>
            <SettingsPage settings={prefs} defaults={defaults} onChange={changeSettings} />
          </>
        )}
        {/* Terminals stay mounted (hidden) while Settings is open, so they don't reconnect. */}
        <div className={view !== 'terminals' ? 'hidden' : 'contents'}>
        <header className="flex h-11 shrink-0 items-center gap-2 border-b px-2">
          <SidebarTrigger className="text-muted-foreground" />
          <div className="mx-1 h-4 w-px bg-border" />
          {group && editing === `header:${group.id}` ? (
            <InlineEdit
              value={group.name}
              className="h-7 w-56 text-sm font-semibold"
              onSave={(name) => { setEditing(null); if (name) renameGroup(group, name); }}
              onCancel={() => setEditing(null)}
            />
          ) : (
            <h1
              className={group ? 'cursor-text truncate rounded px-1 text-sm font-semibold hover:bg-accent' : 'truncate text-sm font-semibold'}
              title={group ? 'Click to rename' : undefined}
              onClick={() => group && setEditing(`header:${group.id}`)}
            >
              {group ? group.name : 'No group'}
            </h1>
          )}
          {group?.dir && <span className="truncate font-mono text-[11px] text-muted-foreground">{group.dir}</span>}
          {note && <p className="truncate text-xs text-destructive" role="alert">{note}</p>}
          {group && (
            <Button type="button" size="sm" className="ml-auto h-7 gap-1 px-2.5 text-xs" onClick={addTerminal}>
              <Plus className="size-3.5" />
              Terminal
            </Button>
          )}
        </header>
        <TerminalArea
          group={group}
          groups={state.groups}
          live={view === 'terminals'}
          sessions={state.sessions}
          onAddGroup={addGroup}
          onAddTerminal={addTerminal}
          onClose={requestClose}
          onCloseGroup={requestCloseGroup}
          onRename={renameSession}
          onLayout={saveLayout}
          options={terminalOptions}
          dock={dockSettings}
          onApi={(api) => {
            dockApi.current = api;
            setActiveId(api.activePanel?.id || null);
            if (!dockHooks.current.has(api)) {
              dockHooks.current.add(api);
              api.onDidActivePanelChange((e) => {
                if (dockApi.current !== api) return;
                setActiveId(e?.panel?.id || null);
              });
            }
            const id = pendingFocus.current;
            if (id) setTimeout(() => { pendingFocus.current = null; api.getPanel(id)?.api.setActive(); }, 0);
          }}
          onCreateGroup={createFirstGroup}
          leaderLabel={keyDefaults.leaderLabel(prefs?.leader)}
          onOpenHooks={openSettings}
          placementRef={placementRef}
          onExit={onExit}
        />
        </div>
      </SidebarInset>

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        groups={state.groups}
        sessions={state.sessions}
        actions={paletteActions}
        onGroup={(id) => { setEditing(null); setView('terminals'); setCurrent(id); }}
        onWindow={goToWindow}
      />

      {/* Waiting for the key after the leader: the key hint popup, or a small badge when hints are off
          (and in repeat mode). Both float over the terminals without taking focus. */}
      {leaderState === 'leader' && prefs?.keyHints !== false && <KeyHints leader={prefs?.leader} bindings={prefs?.bindings} />}
      {leaderState !== 'idle' && !(leaderState === 'leader' && prefs?.keyHints !== false) && (
        <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex items-center gap-2 rounded-full border bg-popover/95 px-3 py-1.5 font-mono text-xs text-popover-foreground shadow-lg backdrop-blur animate-in fade-in-0 zoom-in-95">
          <span className="size-1.5 animate-pulse rounded-full bg-primary" />
          {leaderState === 'leader' ? `${keyDefaults.leaderLabel(prefs?.leader)} …` : 'h j k l to keep moving'}
        </div>
      )}

      {dialogs}
    </SidebarProvider>
  );
}
