'use client';

import { Plus, SquareTerminal } from 'lucide-react';
import TerminalPane from './terminal-pane';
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

export default function TerminalGrid({ group, sessions, onAddGroup, onAddTerminal, onClose, onExit }) {
  const panes = group ? sessions.filter((s) => s.groupId === group.id) : [];
  if (!group) return <Empty title="Create a group to start." action="New group" onClick={onAddGroup} />;
  if (!panes.length) return <Empty title="This group has no terminals." action="New terminal" onClick={onAddTerminal} />;
  return (
    <div className="grid min-h-0 flex-1 auto-rows-[minmax(16rem,1fr)] grid-cols-[repeat(auto-fit,minmax(min(100%,36rem),1fr))] gap-2 overflow-auto p-2">
      {panes.map((session) => (
        <TerminalPane key={session.id} session={session} onClose={onClose} onExit={onExit} />
      ))}
    </div>
  );
}
