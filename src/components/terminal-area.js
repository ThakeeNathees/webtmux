'use client';

import { useState } from 'react';
import { cn } from '@/lib/utils';
import { Keyboard, Plug, Plus, SquareTerminal } from 'lucide-react';
import TerminalDock from './terminal-dock';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

// Shown when there are no groups yet. Hook install joins it in phase 10.
function FirstRun({ onCreate, leader, onOpenHooks }) {
  const [name, setName] = useState('');
  const [dir, setDir] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try { await onCreate(name.trim(), dir.trim()); } catch (err) { setError(err.message); }
    setBusy(false);
  };
  return (
    <div className="flex h-full items-center justify-center overflow-auto p-6">
      <form onSubmit={submit} className="w-full max-w-md rounded-xl border bg-card p-6 shadow-window">
        <span className="mb-4 flex size-10 items-center justify-center rounded-lg bg-primary/15 text-primary">
          <SquareTerminal className="size-5" />
        </span>
        <h2 className="text-base font-semibold tracking-tight">Create your first group</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          A group keeps the terminals for one task together, like a coding agent and a reviewer.
        </p>
        <div className="mt-5 grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="first-name" className="text-xs">Name</Label>
            <Input id="first-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="api-refactor" maxLength={40} autoComplete="off" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="first-dir" className="text-xs">Start directory <span className="text-muted-foreground">(optional)</span></Label>
            <Input id="first-dir" value={dir} onChange={(e) => setDir(e.target.value)} placeholder="~/projects/app" className="font-mono text-xs" autoComplete="off" spellCheck={false} />
          </div>
          {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
          <Button type="submit" disabled={busy} className="mt-1 gap-1">
            <Plus className="size-4" />
            Create group
          </Button>
        </div>
        {onOpenHooks && (
          <div className="mt-5 flex items-center justify-between gap-3 border-t pt-4 text-xs text-muted-foreground">
            <span className="flex items-start gap-2">
              <Plug className="mt-px size-3.5 shrink-0" />
              Optional: see when Claude Code or Cursor is done or needs you.
            </span>
            <Button type="button" size="sm" variant="outline" className="h-7 shrink-0 text-xs" onClick={onOpenHooks}>
              Set up hooks
            </Button>
          </div>
        )}
        <p className="mt-4 flex items-start gap-2 border-t pt-4 text-xs text-muted-foreground">
          <Keyboard className="mt-px size-3.5 shrink-0" />
          <span>
            Press <kbd className="rounded border bg-muted px-1 font-mono">{leader}</kbd> then a key to work without the mouse:
            {' '}<kbd className="font-mono">h j k l</kbd> move between windows, <kbd className="font-mono">:</kbd> opens the command palette.
          </span>
        </p>
      </form>
    </div>
  );
}

function Empty({ title, action, onClick }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
      <span className="flex size-10 items-center justify-center rounded-lg border bg-card text-muted-foreground">
        <SquareTerminal className="size-5" />
      </span>
      <p className="text-sm text-muted-foreground">{title}</p>
      <Button size="sm" variant="secondary" className="gap-1" onClick={onClick}>
        <Plus className="size-3.5" />
        {action}
      </Button>
    </div>
  );
}

export default function TerminalArea({
  group, groups = [], sessions, onAddGroup, onAddTerminal, onClose, onCloseGroup, onExit, onRename, onLayout, options, dock,
  onApi, placementRef, onCreateGroup, leaderLabel = 'Ctrl+;', onOpenHooks, live = true,
}) {
  const panes = group ? sessions.filter((s) => s.groupId === group.id) : [];
  // Visited groups stay mounted. A group is created only once you open it, so the rest stay disconnected.
  const [kept, setKept] = useState([]);
  const keep = group && !kept.includes(group.id) ? [...kept, group.id] : kept;
  if (keep !== kept) setKept(keep);
  if (!group) return onCreateGroup ? <FirstRun onCreate={onCreateGroup} leader={leaderLabel} onOpenHooks={onOpenHooks} /> : <Empty title="Create a group to start." action="New group" onClick={onAddGroup} />;
  const open = groups.filter((g) => keep.includes(g.id) && sessions.some((s) => s.groupId === g.id));
  if (!open.length) return <Empty title="This group has no terminals." action="New terminal" onClick={onAddTerminal} />;
  return (
    <div className="relative min-h-0 flex-1">
      {open.map((g) => {
        const active = live && g.id === group.id;
        return (
          <div
            key={g.id}
            // opacity keeps the box at full size. `hidden` (display:none) collapses it to 0 and the next paint flickers.
            className={cn('absolute inset-0 flex min-h-0 flex-col', active ? 'z-10' : 'z-0 opacity-0 pointer-events-none')}
            inert={active ? undefined : true}
          >
            <TerminalDock group={g} sessions={sessions} onClose={onClose} onCloseGroup={onCloseGroup} onExit={onExit} onRename={onRename} onLayout={onLayout} options={options} dock={dock} onApi={onApi} placementRef={placementRef} shown={active} />
          </div>
        );
      })}
      {!panes.length && (
        <div className="absolute inset-0">
          <Empty title="This group has no terminals." action="New terminal" onClick={onAddTerminal} />
        </div>
      )}
    </div>
  );
}
