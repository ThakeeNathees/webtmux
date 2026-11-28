'use client';

import { Plus, SquareTerminal } from 'lucide-react';
import TerminalDock from './terminal-dock';
import { Button } from '@/components/ui/button';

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

export default function TerminalArea({ group, sessions, onAddGroup, onAddTerminal, onClose, onExit, onRename, onLayout, options, onApi, placementRef }) {
  const panes = group ? sessions.filter((s) => s.groupId === group.id) : [];
  if (!group) return <Empty title="Create a group to start." action="New group" onClick={onAddGroup} />;
  if (!panes.length) return <Empty title="This group has no terminals." action="New terminal" onClick={onAddTerminal} />;
  // Keyed by group: switching groups builds a new dock (terminals reattach, as before phase 2).
  return <TerminalDock key={group.id} group={group} sessions={sessions} onClose={onClose} onExit={onExit} onRename={onRename} onLayout={onLayout} options={options} onApi={onApi} placementRef={placementRef} />;
}
