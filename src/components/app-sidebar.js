'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Folder, LayoutDashboard, MoreHorizontal, Pencil, Plus, Settings, SquareTerminal, Trash2 } from 'lucide-react';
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

const DRAG_THRESHOLD = 5;

function Initial({ name }) {
  return (
    <span className="flex size-4 shrink-0 items-center justify-center rounded-[4px] bg-sidebar-border text-[10px] font-semibold uppercase leading-none text-sidebar-foreground">
      {name.trim().charAt(0) || '?'}
    </span>
  );
}

function DragGrip(props) {
  return (
    <span
      data-drag-handle
      className="flex size-4 shrink-0 cursor-grab touch-none items-center justify-center text-muted-foreground active:cursor-grabbing"
      {...props}
    >
      <svg width="8" height="14" viewBox="0 0 8 14" fill="currentColor" aria-hidden>
        {Array.from({ length: 8 }, (_, i) => (
          <circle key={i} cx={i % 2 ? 6.5 : 1.5} cy={1.5 + Math.floor(i / 2) * 4} r="1.5" />
        ))}
      </svg>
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

function pickTarget(clientY, dragId, groups, itemRefs) {
  const rows = groups
    .filter((g) => g.id !== dragId)
    .map((g) => {
      const el = itemRefs.current[g.id];
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { id: g.id, top: r.top, height: r.height };
    })
    .filter(Boolean)
    .sort((a, b) => a.top - b.top);
  if (!rows.length) return null;
  for (const row of rows) {
    if (clientY < row.top + row.height / 2) return { over: row.id, after: false };
  }
  const last = rows[rows.length - 1];
  return { over: last.id, after: true };
}

function stackTops(ids, heights) {
  const tops = {};
  let y = 0;
  for (const id of ids) {
    tops[id] = y;
    y += heights[id] ?? 0;
  }
  return tops;
}

export default function AppSidebar({
  groups, sessions, current, editing, onEdit, onSelect, onAdd, onRename, onSetDir, onRemove, onReorder,
  view, onOpenDashboard, onOpenSettings, usage, memoryThreshold,
}) {
  const { state } = useSidebar();
  const collapsed = state === 'collapsed';
  const [drag, setDrag] = useState(null);
  const [shifts, setShifts] = useState({});
  const itemRefs = useRef({});
  const dragRef = useRef(null);
  const pendingRef = useRef(null);
  const groupsRef = useRef(groups);
  const onReorderRef = useRef(onReorder);
  groupsRef.current = groups;
  onReorderRef.current = onReorder;
  dragRef.current = drag;

  useLayoutEffect(() => {
    if (!drag?.over) {
      setShifts({});
      return;
    }
    const ids = groups.map((g) => g.id);
    const heights = Object.fromEntries(ids.map((id) => [id, itemRefs.current[id]?.offsetHeight ?? 0]));
    const naturalTops = stackTops(ids, heights);
    const preview = reorder(ids, drag.id, drag.over, drag.after);
    const previewTops = stackTops(preview, heights);
    const next = {};
    for (const id of ids) {
      if (id === drag.id) continue;
      const dy = previewTops[id] - naturalTops[id];
      if (dy) next[id] = dy;
    }
    setShifts(next);
  }, [drag?.id, drag?.over, drag?.after, groups]);

  useEffect(() => {
    const finish = () => {
      pendingRef.current = null;
      const active = dragRef.current;
      dragRef.current = null;
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
      if (active?.over && active.id !== active.over) {
        const ids = groupsRef.current.map((g) => g.id);
        onReorderRef.current(reorder(ids, active.id, active.over, active.after));
      }
      setDrag(null);
      setShifts({});
    };

    const onPointerMove = (e) => {
      const pending = pendingRef.current;
      if (pending && !dragRef.current) {
        if (Math.hypot(e.clientX - pending.x, e.clientY - pending.y) < DRAG_THRESHOLD) return;
        const el = itemRefs.current[pending.id];
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const next = {
          id: pending.id,
          over: null,
          after: false,
          x: rect.left,
          y: rect.top,
          w: rect.width,
          h: rect.height,
          offsetX: pending.x - rect.left,
          offsetY: pending.y - rect.top,
        };
        dragRef.current = next;
        setDrag(next);
        document.body.style.userSelect = 'none';
        document.body.style.cursor = 'grabbing';
        pendingRef.current = null;
      }
      const active = dragRef.current;
      if (!active) return;
      const pick = pickTarget(e.clientY, active.id, groupsRef.current, itemRefs);
      const next = {
        ...active,
        x: e.clientX - active.offsetX,
        y: e.clientY - active.offsetY,
        over: pick?.over ?? active.over,
        after: pick?.after ?? active.after,
      };
      dragRef.current = next;
      setDrag(next);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
    };
  }, []);

  const ghost = drag && !collapsed ? groups.find((g) => g.id === drag.id) : null;

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" className="pointer-events-none" tabIndex={-1}>
              <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary/15 text-primary">
                <SquareTerminal className="size-4" />
              </span>
              <span className="font-semibold tracking-tight">webtmux</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton isActive={view === 'dashboard'} tooltip="Dashboard" onClick={onOpenDashboard}>
                <LayoutDashboard />
                <span>Dashboard</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>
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
                const dragging = drag?.id === g.id;
                return (
                  <SidebarMenuItem
                    key={g.id}
                    ref={(el) => { itemRefs.current[g.id] = el; }}
                    style={{
                      transform: shifts[g.id] != null ? `translateY(${shifts[g.id]}px)` : undefined,
                      transition: drag ? 'transform 180ms cubic-bezier(0.25, 1, 0.5, 1)' : undefined,
                    }}
                    className={cn(dragging && 'opacity-0')}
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
                        isActive={active && view === 'terminals'}
                        tooltip={g.dir ? `${g.name} · ${g.dir}` : g.name}
                        onClick={() => onSelect(g.id)}
                        className="relative h-auto min-h-8 py-1.5 group-has-data-[sidebar=menu-action]/menu-item:pr-16 data-[active=true]:before:absolute data-[active=true]:before:inset-y-1.5 data-[active=true]:before:left-0 data-[active=true]:before:w-0.5 data-[active=true]:before:rounded-full data-[active=true]:before:bg-primary"
                      >
                        <span className="relative">
                          {collapsed ? <Initial name={g.name} /> : (
                            <DragGrip
                              onPointerDown={(e) => {
                                if (e.button !== 0) return;
                                e.preventDefault();
                                pendingRef.current = { id: g.id, x: e.clientX, y: e.clientY };
                              }}
                            />
                          )}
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
                          <SidebarMenuAction showOnHover className="cursor-pointer">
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
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton isActive={view === 'settings'} tooltip="Settings" onClick={onOpenSettings}>
              <Settings />
              <span>Settings</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        <MemoryIndicator machine={usage?.machine} threshold={memoryThreshold ?? 90} />
      </SidebarFooter>
      <SidebarRail />
      {ghost && (
        <div
          className="fixed z-[200] pointer-events-none flex min-w-0 items-center gap-2 rounded-md border border-primary/40 bg-sidebar px-2 py-1.5 text-sidebar-foreground shadow-lg ring-1 ring-primary/25"
          style={{ left: drag.x, top: drag.y, width: drag.w, minHeight: drag.h }}
        >
          <DragGrip />
          <span className="truncate text-sm">{ghost.name}</span>
        </div>
      )}
    </Sidebar>
  );
}