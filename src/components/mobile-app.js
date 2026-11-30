'use client';

// The phone layout: a list of groups, then a group's terminals, then one terminal full screen.
// Each step is a browser history entry, so the phone's Back gesture walks back up.

import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft, ChevronRight, Folder, Keyboard, LayoutDashboard, MoreVertical, Pencil, Plus, Settings, SquareTerminal, Trash2, X,
} from 'lucide-react';
import TerminalPane from './terminal-pane';
import SettingsPage from './settings-page';
import StatusIndicator, { STATE_LABEL, mostUrgent } from './status-indicator';
import DashboardPage from './dashboard-page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

const HOME = { screen: 'groups' };
const FONT_KEY = 'webtmux-mobile-font';
const MIN_FONT = 8;
const MAX_FONT = 22;
const MENU_ITEM = 'py-2.5';

function useHistoryNav() {
  const [nav, setNav] = useState(() => window.history.state?.wt || HOME);
  const leaving = useRef(false); // a Back is on its way; don't send a second one
  useEffect(() => {
    const onPop = (e) => { leaving.current = false; setNav(e.state?.wt || HOME); };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const go = (next) => {
    window.history.pushState({ ...window.history.state, wt: next }, '');
    setNav(next);
  };
  const back = () => {
    if (leaving.current) return;
    leaving.current = true;
    window.history.back();
  };
  return { nav, go, back };
}

// The visible height, which shrinks when the on-screen keyboard opens (iOS doesn't resize the page).
function useVisibleArea() {
  const [area, setArea] = useState(null);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return undefined;
    const update = () => setArea({ height: vv.height, top: vv.offsetTop });
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => { vv.removeEventListener('resize', update); vv.removeEventListener('scroll', update); };
  }, []);
  return area;
}

function Header({ title, subtitle, onBack, children }) {
  return (
    <header className="flex h-14 shrink-0 items-center gap-1 border-b px-2">
      {onBack ? (
        <Button type="button" variant="ghost" size="icon" className="size-11" aria-label="Back" onClick={onBack}>
          <ChevronLeft className="size-6" />
        </Button>
      ) : (
        <span className="mx-1 flex size-9 items-center justify-center rounded-md bg-primary/15 text-primary">
          <SquareTerminal className="size-5" />
        </span>
      )}
      <div className="min-w-0 flex-1 px-1">
        <h1 className="truncate text-base font-semibold leading-tight">{title}</h1>
        {subtitle && <p className="truncate font-mono text-[11px] text-muted-foreground">{subtitle}</p>}
      </div>
      {children}
    </header>
  );
}

function Row({ title, subtitle, status, onOpen, menu, menuLabel }) {
  return (
    <li className="flex items-stretch rounded-xl border bg-card">
      <button type="button" onClick={onOpen} className="flex min-h-16 min-w-0 flex-1 items-center gap-3 rounded-l-xl px-4 py-3 text-left active:bg-accent">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-base font-medium">{title}</span>
          {subtitle && <span className="block truncate text-xs text-muted-foreground">{subtitle}</span>}
        </span>
        <StatusIndicator state={status} />
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" aria-label={menuLabel} className="flex w-12 shrink-0 items-center justify-center rounded-r-xl border-l text-muted-foreground active:bg-accent">
            <MoreVertical className="size-5" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">{menu}</DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}

const ESC = '\x1b';
const KEYS = [
  { label: 'Esc', data: ESC },
  { label: 'Tab', data: '\t' },
  { label: '⇧Tab', data: `${ESC}[Z` },
  { label: 'Ctrl', ctrl: true },
  { label: '↑', arrow: 'A', name: 'Up' },
  { label: '↓', arrow: 'B', name: 'Down' },
  { label: '←', arrow: 'D', name: 'Left' },
  { label: '→', arrow: 'C', name: 'Right' },
  { label: '^C', data: '\x03', name: 'Control C' },
  { label: 'Enter', data: '\r' },
  { label: '/', data: '/' },
  { label: '|', data: '|' },
  { label: '-', data: '-' },
  { label: '~', data: '~' },
];

function TerminalScreen({ session, options, onBack, onRename, onClose, onExit }) {
  const control = useRef(null);
  const ctrlRef = useRef(false);
  const [ctrl, setCtrl] = useState(false);
  const [fontSize, setFontSize] = useState(() => {
    try {
      const saved = Number(localStorage.getItem(FONT_KEY));
      if (saved >= MIN_FONT && saved <= MAX_FONT) return saved;
    } catch (_) { /* storage blocked: use the default */ }
    return 12;
  });
  const resize = (by) => {
    const next = Math.min(MAX_FONT, Math.max(MIN_FONT, fontSize + by));
    setFontSize(next);
    try { localStorage.setItem(FONT_KEY, String(next)); } catch (_) { /* not remembered */ }
  };

  const armCtrl = (on) => { ctrlRef.current = on; setCtrl(on); };
  // With Ctrl armed, the next typed character becomes its control code (c → Ctrl+C).
  const transformInput = (data) => {
    if (!ctrlRef.current || data.length !== 1) return data;
    armCtrl(false);
    const code = data.toUpperCase().charCodeAt(0);
    return code >= 64 && code <= 95 ? String.fromCharCode(code - 64) : data;
  };

  const press = (key) => {
    if (key.ctrl) { armCtrl(!ctrlRef.current); return; }
    armCtrl(false);
    const pane = control.current;
    if (!pane) return;
    pane.send(key.arrow ? `${ESC}${pane.applicationCursor() ? 'O' : '['}${key.arrow}` : key.data);
  };

  return (
    <>
      <Header title={session.title} subtitle={STATE_LABEL[session.status?.state]} onBack={onBack}>
        <StatusIndicator state={session.status?.state} />
        <Button type="button" variant="ghost" size="icon" className="size-11" aria-label="Smaller text" disabled={fontSize <= MIN_FONT} onClick={() => resize(-1)}>
          <span className="text-xs font-semibold">A−</span>
        </Button>
        <Button type="button" variant="ghost" size="icon" className="size-11" aria-label="Larger text" disabled={fontSize >= MAX_FONT} onClick={() => resize(1)}>
          <span className="text-base font-semibold">A+</span>
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="ghost" size="icon" className="size-11" aria-label="Terminal menu">
              <MoreVertical className="size-5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuItem className={MENU_ITEM} onSelect={onRename}><Pencil />Rename</DropdownMenuItem>
            <DropdownMenuItem className={MENU_ITEM} variant="destructive" onSelect={onClose}><X />Close terminal</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </Header>
      <div className="min-h-0 flex-1">
        <TerminalPane
          key={session.id}
          session={session}
          options={{ ...options, fontSize }}
          onExit={onExit}
          touch
          controlRef={control}
          transformInput={transformInput}
        />
      </div>
      {/* Keys a phone keyboard lacks. Pressing one must not move focus, or the keyboard closes. */}
      <div className="flex shrink-0 gap-1 border-t bg-sidebar p-1.5" onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()}>
        <button type="button" aria-label="Show or hide keyboard" onClick={() => control.current?.toggleKeyboard()} className="flex h-11 w-12 shrink-0 items-center justify-center rounded-md border bg-primary/15 text-primary active:bg-accent">
          <Keyboard className="size-5" />
        </button>
        <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none]">
          {KEYS.map((key) => (
            <button
              key={key.label}
              type="button"
              aria-label={key.name || key.label}
              aria-pressed={key.ctrl ? ctrl : undefined}
              onClick={() => press(key)}
              className={cn(
                'h-11 min-w-12 shrink-0 rounded-md border bg-background px-3 font-mono text-sm active:bg-accent',
                key.ctrl && ctrl && 'border-primary bg-primary text-primary-foreground',
              )}
            >
              {key.label}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

export default function MobileApp({
  state, note, options, defaults, onLoadDefaults, onChangeSettings, onViewing,
  onRemote, onAwake, onAddGroup, onAddTerminal, onRenameGroup, onRenameSession, onSetDir, onRemoveGroup, onCloseSession, onExit,
}) {
  const { nav, go, back } = useHistoryNav();
  const area = useVisibleArea();
  const [renaming, setRenaming] = useState(null); // { item, kind: 'group' | 'session', value }
  const loaded = Boolean(state.settings);
  const { groups, sessions } = state;
  const group = groups.find((g) => g.id === nav.groupId) || null;
  const session = sessions.find((s) => s.id === nav.sessionId) || null;
  const missing = loaded && (
    (nav.screen === 'terminals' && !group) || (nav.screen === 'terminal' && !session)
  );

  // The group or terminal on screen was closed or deleted: step back.
  useEffect(() => { if (missing) back(); }, [missing, nav]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    onViewing(nav.groupId || null, nav.screen === 'terminal' ? nav.sessionId : null);
  }, [nav.screen, nav.groupId, nav.sessionId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (nav.screen === 'settings') onLoadDefaults(); }, [nav.screen]); // eslint-disable-line react-hooks/exhaustive-deps

  const rename = (kind, item) => setRenaming({ kind, item, value: kind === 'group' ? item.name : item.title });
  const saveName = () => {
    const name = renaming.value.trim();
    const { kind, item } = renaming;
    setRenaming(null);
    if (kind === 'group') { if (name && name !== item.name) onRenameGroup(item, name); }
    else if (name !== item.title) onRenameSession(item, name);
  };
  const openNewTerminal = async () => {
    const made = await onAddTerminal(group.id);
    if (made) go({ screen: 'terminal', groupId: group.id, sessionId: made.id });
  };
  const openNewGroup = async () => {
    const made = await onAddGroup();
    if (made) go({ screen: 'terminals', groupId: made.id });
  };

  let screen = null;
  if (nav.screen === 'terminal' && session) {
    screen = (
      <TerminalScreen
        session={session}
        options={options}
        onBack={back}
        onRename={() => rename('session', session)}
        onClose={() => onCloseSession(session)}
        onExit={onExit}
      />
    );
  } else if (nav.screen === 'terminals' && group) {
    const list = sessions.filter((s) => s.groupId === group.id);
    screen = (
      <>
        <Header title={group.name} subtitle={group.dir} onBack={back} />
        <main className="min-h-0 flex-1 overflow-y-auto p-3">
          {!list.length && <p className="py-10 text-center text-sm text-muted-foreground">No terminals in this group.</p>}
          <ul className="grid gap-2">
            {list.map((s) => (
              <Row
                key={s.id}
                title={s.title}
                subtitle={STATE_LABEL[s.status?.state]}
                status={s.status?.state}
                onOpen={() => go({ screen: 'terminal', groupId: group.id, sessionId: s.id })}
                menuLabel={`Menu for ${s.title}`}
                menu={(
                  <>
                    <DropdownMenuItem className={MENU_ITEM} onSelect={() => rename('session', s)}><Pencil />Rename</DropdownMenuItem>
                    <DropdownMenuItem className={MENU_ITEM} variant="destructive" onSelect={() => onCloseSession(s)}><X />Close terminal</DropdownMenuItem>
                  </>
                )}
              />
            ))}
          </ul>
        </main>
        <footer className="shrink-0 border-t p-3">
          <Button type="button" className="h-12 w-full text-base" onClick={openNewTerminal}><Plus />New terminal</Button>
        </footer>
      </>
    );
  } else if (nav.screen === 'dashboard') {
    screen = (
      <>
        <Header title="Dashboard" onBack={back} />
        <DashboardPage phone tailscale={state.tailscale} remote={state.remote} onRemote={onRemote} awake={state.awake} onAwake={onAwake} />
      </>
    );
  } else if (nav.screen === 'settings') {
    screen = (
      <>
        <Header title="Settings" onBack={back} />
        <SettingsPage phone settings={state.settings} defaults={defaults} onChange={onChangeSettings} />
      </>
    );
  } else {
    const memory = state.usage?.machine;
    screen = (
      <>
        <Header title="webtmux" subtitle={memory ? `Memory ${Math.round(memory.percent)}%` : null}>
          <Button type="button" variant="ghost" size="icon" className="size-11" aria-label="Settings" onClick={() => go({ screen: 'settings' })}>
            <Settings className="size-5" />
          </Button>
        </Header>
        <main className="min-h-0 flex-1 overflow-y-auto p-3">
          <Button type="button" variant="outline" className="mb-3 h-12 w-full justify-start text-base" onClick={() => go({ screen: 'dashboard' })}>
            <LayoutDashboard />
            Dashboard
          </Button>
          {loaded && !groups.length && <p className="py-10 text-center text-sm text-muted-foreground">No groups yet.</p>}
          <ul className="grid gap-2">
            {groups.map((g) => {
              const list = sessions.filter((s) => s.groupId === g.id);
              return (
                <Row
                  key={g.id}
                  title={g.name}
                  subtitle={`${list.length} ${list.length === 1 ? 'terminal' : 'terminals'}`}
                  status={mostUrgent(list.map((s) => s.status?.state))}
                  onOpen={() => go({ screen: 'terminals', groupId: g.id })}
                  menuLabel={`Menu for ${g.name}`}
                  menu={(
                    <>
                      <DropdownMenuItem className={MENU_ITEM} onSelect={() => rename('group', g)}><Pencil />Rename</DropdownMenuItem>
                      <DropdownMenuItem className={MENU_ITEM} onSelect={() => onSetDir(g)}><Folder />Start directory…</DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem className={MENU_ITEM} variant="destructive" onSelect={() => onRemoveGroup(g)}><Trash2 />Delete group</DropdownMenuItem>
                    </>
                  )}
                />
              );
            })}
          </ul>
        </main>
        <footer className="shrink-0 border-t p-3">
          <Button type="button" className="h-12 w-full text-base" onClick={openNewGroup}><Plus />New group</Button>
        </footer>
      </>
    );
  }

  return (
    <div
      className="fixed inset-x-0 top-0 flex h-dvh flex-col overflow-hidden bg-background pb-[env(safe-area-inset-bottom)]"
      style={area ? { height: area.height, top: area.top } : undefined}
    >
      {note && <p className="shrink-0 bg-destructive/15 px-4 py-2 text-sm text-destructive" role="alert">{note}</p>}
      {screen}
      <Dialog open={!!renaming} onOpenChange={(open) => { if (!open) setRenaming(null); }}>
        <DialogContent>
          <form onSubmit={(e) => { e.preventDefault(); saveName(); }} className="grid gap-4">
            <DialogHeader><DialogTitle>Rename</DialogTitle></DialogHeader>
            <Input
              aria-label="Name"
              maxLength={40}
              autoComplete="off"
              spellCheck={false}
              value={renaming?.value ?? ''}
              onChange={(e) => setRenaming((r) => ({ ...r, value: e.target.value }))}
            />
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setRenaming(null)}>Cancel</Button>
              <Button type="submit">Save</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
