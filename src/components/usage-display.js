'use client';

import { TriangleAlert } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useSidebar } from '@/components/ui/sidebar';
import { cn } from '@/lib/utils';

// 1.2 GB, or 340 MB below a gigabyte.
const gb = (bytes) => (bytes >= 2 ** 30 ? `${(bytes / 2 ** 30).toFixed(1)} GB` : `${Math.round(bytes / 2 ** 20)} MB`);
// Small shares keep one decimal (0.4%), so an idle group doesn't read as exactly zero.
const percent = (n) => (n > 0 && n < 10 ? `${n.toFixed(1)}%` : `${Math.round(n)}%`);

// Whole-machine memory: percent and bar. Above the alert threshold the whole block turns red and
// shows a warning icon, so the alert doesn't rely on color alone. Stays visible when collapsed.
export function MemoryIndicator({ machine, threshold }) {
  const { state } = useSidebar();
  if (!machine) return null;
  const alert = machine.percent > threshold;
  const collapsed = state === 'collapsed';
  const details = (
    <div className="grid gap-0.5 text-xs">
      <div>Memory {gb(machine.used)} of {gb(machine.total)} ({percent(machine.percent)})</div>
      {machine.swapTotal > 0 && <div>Swap {gb(machine.swapUsed)} of {gb(machine.swapTotal)}</div>}
      <div className="opacity-70">Alert above {threshold}% · whole machine</div>
      {machine.approximate && <div className="opacity-70">Approximate on this system</div>}
    </div>
  );
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div
          role="meter"
          aria-label="Memory in use"
          aria-valuenow={Math.round(machine.percent)}
          aria-valuemin={0}
          aria-valuemax={100}
          className={cn(
            'rounded-md border px-2 py-1.5 transition-colors',
            alert ? 'border-destructive/60 bg-destructive/15 text-destructive' : 'border-sidebar-border bg-sidebar-accent/40 text-sidebar-foreground',
            collapsed && 'px-1 py-1',
          )}
        >
          {collapsed ? (
            <div className="flex flex-col items-center gap-1">
              {alert && <TriangleAlert className="size-3" />}
              <span className="text-[10px] font-semibold tabular-nums">{Math.round(machine.percent)}</span>
              <Bar value={machine.percent} alert={alert} className="h-1 w-full" />
            </div>
          ) : (
            <>
              <div className="mb-1 flex items-center gap-1.5 text-[11px]">
                {alert && <TriangleAlert className="size-3.5" />}
                <span className={cn('font-medium', !alert && 'text-muted-foreground')}>Memory</span>
                <span className="ml-auto font-semibold tabular-nums">{percent(machine.percent)}</span>
              </div>
              <Bar value={machine.percent} alert={alert} className="h-1.5" />
            </>
          )}
        </div>
      </TooltipTrigger>
      <TooltipContent side="right" align="end">{details}</TooltipContent>
    </Tooltip>
  );
}

function Bar({ value, alert, className }) {
  return (
    <div className={cn('overflow-hidden rounded-full', alert ? 'bg-destructive/25' : 'bg-sidebar-border', className)}>
      <div
        className={cn('h-full rounded-full transition-[width] duration-500', alert ? 'bg-destructive' : 'bg-primary')}
        style={{ width: `${Math.min(100, Math.max(0, value))}%` }}
      />
    </div>
  );
}

// "mem 10% · cpu 4%" under a group name; hovering lists each terminal in GB.
export function GroupUsage({ usage, sessions, usageBySession }) {
  if (!usage) return null;
  const cpu = usage.cpu === null ? '–' : percent(usage.cpu);
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="block truncate text-[10.5px] leading-tight text-muted-foreground tabular-nums">
          mem {percent(usage.memPercent)} · cpu {cpu}
        </span>
      </TooltipTrigger>
      <TooltipContent side="right" align="start">
        <div className="grid gap-0.5 text-xs">
          <div className="font-medium">{gb(usage.mem)} · cpu {cpu}</div>
          {sessions.map((s) => {
            const one = usageBySession[s.id];
            return (
              <div key={s.id} className="flex justify-between gap-4 opacity-80">
                <span className="truncate">{s.title ?? s.name}</span>
                <span className="tabular-nums">{one ? `${gb(one.mem)} · ${one.cpu === null ? '–' : percent(one.cpu)}` : '–'}</span>
              </div>
            );
          })}
          <div className="opacity-60">Shares of the whole machine</div>
        </div>
      </TooltipContent>
    </Tooltip>
  );
}
