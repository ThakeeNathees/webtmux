'use client';

import { createContext, useContext, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { DockviewReact } from 'dockview-react';
import 'dockview-react/dist/styles/dockview.css';
import { AppWindow, LayoutGrid, Maximize2, Minimize2, SquareTerminal, X } from 'lucide-react';
import TerminalPane from './terminal-pane';
import InlineEdit from './inline-edit';
import StatusIndicator from './status-indicator';
import { cn } from '@/lib/utils';

// Dockview's spaced theme supplies the layout rules (gaps, rounded windows); globals.css maps its
// colors to our tokens under .wt-dock.
const THEME = { name: 'webtmux', className: 'dockview-theme-abyss-spaced', colorScheme: 'dark' };

// Arrangement per group from this page, newest first. Also saved on the server (debounced by the app).
const layouts = new Map();

const DockContext = createContext(null);

// Re-renders the caller whenever one of the given dockview events fires.
function useEvents(subscribe) {
  const [, bump] = useReducer((n) => n + 1, 0);
  useEffect(() => {
    const subs = subscribe(bump);
    return () => subs.forEach((s) => s.dispose());
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}

function TerminalPanel({ api, params }) {
  const ctx = useContext(DockContext);
  const session = ctx.sessions.get(params.sessionId);
  if (!session) return null;
  return <TerminalPane session={session} panelApi={api} onExit={ctx.onExit} options={ctx.options} shown={ctx.shown} />;
}

function IconButton({ label, onClick, children, className }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      // Keep dockview from starting a drag or stealing focus from the terminal.
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => { e.stopPropagation(); onClick(); }}
      className={cn(
        'flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground',
        className,
      )}
    >
      {children}
    </button>
  );
}

function Tab({ api, params }) {
  const ctx = useContext(DockContext);
  useEvents((bump) => [api.onDidTitleChange(bump), api.onDidActiveChange(bump)]);
  const [editing, setEditing] = useState(false);
  const session = ctx.sessions.get(params.sessionId);
  return (
    <div className="group/tab flex h-full min-w-0 items-center gap-1.5 pl-2.5 pr-1 text-xs">
      <SquareTerminal className="size-3.5 shrink-0 text-muted-foreground" />
      <StatusIndicator state={session?.status?.state} />
      {editing && session ? (
        <InlineEdit
          value={session.name || ''}
          placeholder={session.command || 'name'}
          className="w-32"
          onSave={(name) => { setEditing(false); ctx.onRename(session, name); }}
          onCancel={() => setEditing(false)}
        />
      ) : (
        <span
          className="truncate font-medium"
          title="Double-click to rename"
          onDoubleClick={(e) => { e.stopPropagation(); setEditing(true); }}
        >
          {api.title}
        </span>
      )}
      <IconButton
        label={`Close ${api.title}`}
        className="size-5 opacity-60 group-hover/tab:opacity-100"
        onClick={() => session && ctx.onClose(session)}
      >
        <X className="size-3" />
      </IconButton>
    </div>
  );
}

function GroupActions({ api, containerApi, group }) {
  useEvents((bump) => [api.onDidLocationChange(bump), containerApi.onDidMaximizedGroupChange(bump)]);
  const floating = api.location.type === 'floating';
  const maximized = !floating && api.isMaximized();
  return (
    <div className="flex h-full items-center gap-0.5 pr-1.5">
      {floating ? (
        <IconButton label="Dock window" onClick={() => api.moveTo({ position: 'right' })}>
          <LayoutGrid className="size-3.5" />
        </IconButton>
      ) : (
        <IconButton label="Float window" onClick={() => containerApi.addFloatingGroup(group, floatOpts(ctx.dock))}>
          <AppWindow className="size-3.5" />
        </IconButton>
      )}
      {!floating && (
        <IconButton
          label={maximized ? 'Restore' : 'Maximize'}
          onClick={() => (maximized ? api.exitMaximized() : api.maximize())}
        >
          {maximized ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
        </IconButton>
      )}
    </div>
  );
}

// The window title: the name the owner gave it, else the running command (from the server).
const titleOf = (s) => s.title ?? s.name ?? 'shell';

// Starting arrangement: columns first, then rows (1 → [a], 2 → [a|b], 3 → [a|b / c], …).
const floatOpts = (dock) => ({
  width: dock?.floatingWidth ?? 640,
  height: dock?.floatingHeight ?? 400,
});

// A new terminal goes next to the active window: `placement` is 'right' (default), 'below', 'within' (tab), or 'floating'.
function addPanel(api, session, index, ids, placement = 'right', dock) {
  const base = { id: session.id, component: 'terminal', title: titleOf(session), params: { sessionId: session.id } };
  if (index === undefined) {
    if (placement === 'floating') return api.addPanel({ ...base, floating: floatOpts(dock) });
    const ref = api.activePanel;
    return api.addPanel(ref ? { ...base, position: { referencePanel: ref.id, direction: placement } } : base);
  }
  if (index === 0) return api.addPanel(base);
  if (index === 1) return api.addPanel({ ...base, position: { referencePanel: ids[0], direction: 'right' } });
  return api.addPanel({ ...base, position: { referencePanel: ids[index - 2], direction: 'below' } });
}

// Makes the panels match the group's sessions: adds new ones, removes gone ones, updates titles.
function sync(api, panes, placementRef, dock) {
  const wanted = new Map(panes.map((s) => [s.id, s]));
  for (const panel of [...api.panels]) {
    if (!wanted.has(panel.id)) api.removePanel(panel);
  }
  for (const s of panes) {
    const panel = api.getPanel(s.id);
    if (!panel) {
      addPanel(api, s, undefined, undefined, placementRef?.current || 'right', dock);
      if (placementRef) placementRef.current = null;
    }
    else if (panel.title !== titleOf(s)) panel.api.setTitle(titleOf(s));
  }
}

const components = { terminal: TerminalPanel };

export default function TerminalDock({
  group, sessions, onClose, onExit, onRename, onLayout, options, dock, onApi, placementRef, shown = true,
}) {
  const apiRef = useRef(null);
  const panes = sessions.filter((s) => s.groupId === group.id);
  const ctx = { sessions: new Map(panes.map((s) => [s.id, s])), onClose, onExit, onRename, options, dock, shown };
  const onLayoutRef = useRef(onLayout);
  onLayoutRef.current = onLayout;
  const onApiRef = useRef(onApi);
  onApiRef.current = onApi;
  const shownRef = useRef(shown);
  shownRef.current = shown;
  const dockRef = useRef(dock);
  dockRef.current = dock;
  const rootRef = useRef(null);
  const key = panes.map((s) => `${s.id}:${titleOf(s)}`).join(',');

  useEffect(() => {
    if (apiRef.current) sync(apiRef.current, panes, placementRef, dockRef.current);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  // The app keeps every visited group's dock mounted. Only the one on screen owns keyboard focus.
  // display:none drops the size, so measure again when this group comes back.
  useLayoutEffect(() => {
    const api = apiRef.current;
    if (!shown || !api) return;
    onApiRef.current?.(api);
    const el = rootRef.current;
    if (el && el.clientWidth && el.clientHeight) api.layout(el.clientWidth, el.clientHeight);
  }, [shown]);

  // Don't clear apiRef here: StrictMode runs this cleanup once right after mount, while the dock lives on.
  useEffect(() => () => {
    const api = apiRef.current;
    if (api) layouts.set(group.id, api.toJSON());
  }, [group.id]);

  return (
    <DockContext.Provider value={ctx}>
      <div ref={rootRef} className="wt-dock min-h-0 flex-1">
        <DockviewReact
          theme={THEME}
          components={components}
          defaultTabComponent={Tab}
          rightHeaderActionsComponent={GroupActions}
          // No second bar on a floating window: the tab docks, the empty header moves it.
          floatingGroupDragHandle="tabbar"
          singleTabMode="default"
          onReady={({ api }) => {
            apiRef.current = api;
            if (shownRef.current) onApiRef.current?.(api);
            // This page's last arrangement first (newest), else the one saved on the server.
            const saved = layouts.get(group.id) || group.layout;
            if (saved) {
              try { api.fromJSON(saved); } catch (_) { api.clear(); }
            }
            if (!api.panels.length) {
              const d = dockRef.current;
              if (panes.length === 1 && d?.newTerminalPlacement === 'floating') {
                addPanel(api, panes[0], undefined, undefined, 'floating', d);
              } else {
                const ids = panes.map((s) => s.id);
                panes.forEach((s, i) => addPanel(api, s, i, ids));
              }
            }
            sync(api, panes, placementRef, dockRef.current);
            api.onDidLayoutChange(() => {
              if (apiRef.current !== api) return;
              const json = api.toJSON();
              layouts.set(group.id, json);
              onLayoutRef.current?.(group.id, json);
            });
          }}
        />
      </div>
    </DockContext.Provider>
  );
}
