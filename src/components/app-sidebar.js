'use client';

import { useState } from 'react';
import { Folder, FolderGit2, MoreHorizontal, Pencil, Plus, Settings, SquareTerminal, Trash2 } from 'lucide-react';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from '@/components/ui/sidebar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import InlineEdit from './inline-edit';
import { GroupUsage, MemoryIndicator } from './usage-display';
import StatusIndicator, { mostUrgent } from './status-indicator';
import { cn } from '@/lib/utils';

function Initial({ name }) {
  return (
    <span className="flex size-4 shrink-0 items-center justify-center rounded-[4px] bg-sidebar-border text-[10px] font-semibold uppercase leading-none text-sidebar-foreground">
      {name.trim().charAt(0) || '?'}
    </span>
  );
}

// Moves `id` before or after `target` in `ids`.
function reorder(ids, id, target, after) {
  const rest = ids.filter((x) => x !== id);
  const at = rest.indexOf(target) + (after ? 1 : 0);
  rest.splice(at, 0, id);
  return rest;
}

export default function AppSidebar({
  groups, sessions, current, editing, onEdit, onSelect, onAdd, onRename, onSetDir, onRemove, onReorder,
  settingsOpen, onOpenSettings, usage, memoryThreshold, githubOpen, onOpenGithub,
}) {
  const { state } = useSidebar();
  const collapsed = state === 'collapsed';
  const [drag, setDrag] = useState(null); // { id, over, after }

  const dropProps = (g) => ({
    onDragOver: (e) => {
      if (!drag || drag.id === g.id) return;
      e.preventDefault();
      const r = e.currentTarget.getBoundingClientRect();
      const after = e.clientY > r.top + r.height / 2;
      if (drag.over !== g.id || drag.after !== after) setDrag({ ...drag, over: g.id, after });
    },
    onDrop: (e) => {
      e.preventDefault();
      if (drag && drag.over && drag.id !== drag.over) {
        onReorder(reorder(groups.map((x) => x.id), drag.id, drag.over, drag.after));
      }
      setDrag(null);
    },
  });

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" className="pointer-events-none" tabIndex={-1}>
              <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary/15 text-primary">
                <SquareTerminal className="size-4" />
              </span>
              <span className="font-semibold tracking-tight">web-tmux</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel className="uppercase tracking-wider text-[11px]">Groups</SidebarGroupLabel>
          <SidebarGroupAction title="New group" onClick={onAdd}>
            <Plus />
            <span className="sr-only">New group</span>
          </SidebarGroupAction>
          <SidebarGroupContent>
            <SidebarMenu>
              {groups.map((g) => {
                const groupSessions = sessions.filter((s) => s.groupId === g.id);
                const count = groupSessions.length;
                const urgent = mostUrgent(groupSessions.map((s) => s.status?.state));
                const active = g.id === current;
                const isEditing = editing === g.id && !collapsed;
                const marker = drag && drag.over === g.id;
                return (
                  <SidebarMenuItem
                    key={g.id}
                    draggable={!isEditing}
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', g.name);
                      setDrag({ id: g.id, over: null, after: false });
                    }}
                    onDragEnd={() => setDrag(null)}
                    {...dropProps(g)}
                    className={cn(
                      drag?.id === g.id && 'opacity-50',
                      marker && !drag.after && 'before:absolute before:inset-x-2 before:-top-px before:h-0.5 before:rounded-full before:bg-primary',
                      marker && drag.after && 'after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:bg-primary',
                    )}
                  >
                    {isEditing ? (
                      <div className="flex h-8 items-center gap-2 rounded-md bg-sidebar-accent px-2">
                        <Initial name={g.name} />
                        <InlineEdit
                          value={g.name}
                          onSave={(name) => { onEdit(null); if (name) onRename(g, name); }}
                          onCancel={() => onEdit(null)}
                          className="flex-1"
                        />
                      </div>
                    ) : (
                      <SidebarMenuButton
                        isActive={active && !settingsOpen && !githubOpen}
                        tooltip={g.dir ? `${g.name} · ${g.dir}` : g.name}
                        onClick={() => {
                          // Clicking the selected group's name renames it; any other group is selected.
                          if (active && !collapsed && !settingsOpen && !githubOpen) onEdit(g.id);
                          else onSelect(g.id);
                        }}
                        className="relative h-auto min-h-8 py-1.5 group-has-data-[sidebar=menu-action]/menu-item:pr-16 data-[active=true]:before:absolute data-[active=true]:before:inset-y-1.5 data-[active=true]:before:left-0 data-[active=true]:before:w-0.5 data-[active=true]:before:rounded-full data-[active=true]:before:bg-primary"
                      >
                        <span className="relative">
                          <Initial name={g.name} />
                          {/* Collapsed sidebar: the group's status sits on its initial. */}
                          <StatusIndicator state={urgent} className="absolute -right-1 -top-1 hidden group-data-[collapsible=icon]:flex [&.size-3]:size-2.5 [&.size-3\.5]:size-2.5" />
                        </span>
                        <span className="flex min-w-0 flex-col">
                          <span className="truncate">{g.name}</span>
                          <GroupUsage
                            usage={usage?.groups?.[g.id]}
                            sessions={sessions.filter((s) => s.groupId === g.id)}
                            usageBySession={usage?.sessions || {}}
                          />
                        </span>
                      </SidebarMenuButton>
                    )}
                    {!isEditing && (
                      <span className="pointer-events-none absolute right-8 top-1/2 flex -translate-y-1/2 items-center gap-1.5 text-[11px] tabular-nums text-muted-foreground group-data-[collapsible=icon]:hidden">
                        <StatusIndicator state={urgent} />
                        {count || ''}
                      </span>
                    )}
                    {!isEditing && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <SidebarMenuAction showOnHover>
                            <MoreHorizontal />
                            <span className="sr-only">Group menu for {g.name}</span>
                          </SidebarMenuAction>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent side="right" align="start" className="w-48">
                          <DropdownMenuItem onSelect={() => { onSelect(g.id); onEdit(g.id); }}>
                            <Pencil />
                            Rename
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => onSetDir(g)}>
                            <Folder />
                            Start directory…
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem variant="destructive" onSelect={() => onRemove(g)}>
                            <Trash2 />
                            Delete group
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
            {!groups.length && (
              <p className="px-2 py-1.5 text-xs text-muted-foreground group-data-[collapsible=icon]:hidden">
                No groups yet.
              </p>
            )}
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <MemoryIndicator machine={usage?.machine} threshold={memoryThreshold ?? 90} />
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton isActive={githubOpen} tooltip="GitHub" onClick={onOpenGithub}>
              <FolderGit2 />
              <span>GitHub</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton isActive={settingsOpen} tooltip="Settings" onClick={onOpenSettings}>
              <Settings />
              <span>Settings</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
