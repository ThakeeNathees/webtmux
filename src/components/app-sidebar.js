'use client';

import { MoreHorizontal, Plus, SquareTerminal, Trash2 } from 'lucide-react';
import {
  Sidebar,
  SidebarContent,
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
} from '@/components/ui/sidebar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

function Initial({ name }) {
  return (
    <span className="flex size-4 shrink-0 items-center justify-center rounded-[4px] bg-sidebar-border text-[10px] font-semibold uppercase leading-none text-sidebar-foreground">
      {name.trim().charAt(0) || '?'}
    </span>
  );
}

export default function AppSidebar({ groups, sessions, current, onSelect, onAdd, onRemove }) {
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
                const count = sessions.filter((s) => s.groupId === g.id).length;
                const active = g.id === current;
                return (
                  <SidebarMenuItem key={g.id}>
                    <SidebarMenuButton
                      isActive={active}
                      tooltip={g.name}
                      onClick={() => onSelect(g.id)}
                      className="relative data-[active=true]:before:absolute data-[active=true]:before:inset-y-1.5 data-[active=true]:before:left-0 data-[active=true]:before:w-0.5 data-[active=true]:before:rounded-full data-[active=true]:before:bg-primary"
                    >
                      <Initial name={g.name} />
                      <span>{g.name}</span>
                    </SidebarMenuButton>
                    <span className="pointer-events-none absolute right-8 top-1/2 -translate-y-1/2 text-[11px] tabular-nums text-muted-foreground group-data-[collapsible=icon]:hidden">
                      {count || ''}
                    </span>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <SidebarMenuAction showOnHover>
                          <MoreHorizontal />
                          <span className="sr-only">Group menu for {g.name}</span>
                        </SidebarMenuAction>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent side="right" align="start" className="w-44">
                        <DropdownMenuItem variant="destructive" onSelect={() => onRemove(g)}>
                          <Trash2 />
                          Delete group
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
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
      <SidebarRail />
    </Sidebar>
  );
}
