'use client';

import { AppWindow, Folder, PanelLeft, SquareTerminal } from 'lucide-react';
import { useSidebar } from '@/components/ui/sidebar';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from '@/components/ui/command';

// Jump to any group or window, or run an action. Opened with leader then ":" (by default).
// Lists move with arrows, or Ctrl+J / Ctrl+K (cmdk's vim bindings).
export default function CommandPalette({ open, onOpenChange, groups, sessions, actions, onGroup, onWindow }) {
  const { toggleSidebar } = useSidebar();
  const run = (fn) => () => { onOpenChange(false); fn(); };
  const all = [...actions, { id: 'sidebar', label: 'Toggle sidebar', icon: <PanelLeft />, run: toggleSidebar }];
  const groupName = new Map(groups.map((g) => [g.id, g.name]));
  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} title="Command palette" description="Jump to a group or window, or run an action">
      <CommandInput placeholder="Jump to a group or window, or run an action…" />
      <CommandList>
        <CommandEmpty>Nothing matches.</CommandEmpty>
        {groups.length > 0 && (
          <CommandGroup heading="Groups">
            {groups.map((g, i) => (
              <CommandItem key={g.id} value={`group ${g.name} ${g.id}`} onSelect={run(() => onGroup(g.id))}>
                <Folder />
                {g.name}
                {i < 9 && <CommandShortcut>{i + 1}</CommandShortcut>}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {sessions.length > 0 && (
          <CommandGroup heading="Windows">
            {sessions.map((s) => (
              <CommandItem
                key={s.id}
                value={`window ${groupName.get(s.groupId)} ${s.title ?? s.name} ${s.id}`}
                onSelect={run(() => onWindow(s))}
              >
                <SquareTerminal />
                <span className="text-muted-foreground">{groupName.get(s.groupId)} ›</span>
                {s.title ?? s.name}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        <CommandSeparator />
        <CommandGroup heading="Actions">
          {all.filter((a) => !a.hidden).map((a) => (
            <CommandItem key={a.id} value={`action ${a.label}`} keywords={a.keywords} onSelect={run(a.run)}>
              {a.icon || <AppWindow />}
              {a.label}
              {a.shortcut && <CommandShortcut>{a.shortcut}</CommandShortcut>}
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}
