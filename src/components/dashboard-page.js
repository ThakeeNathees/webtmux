'use client';

import { LayoutDashboard } from 'lucide-react';

// Nothing lives here yet. Network access and keep awake moved to Settings.
export default function DashboardPage({ phone = false }) {
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <div className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-5 sm:px-6 sm:py-8">
        <div className={phone ? 'hidden' : undefined}>
          <h1 className="text-lg font-semibold tracking-tight">Dashboard</h1>
          <p className="text-xs text-muted-foreground">An overview of this machine and your terminals.</p>
        </div>
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed py-16 text-center">
          <span className="flex size-10 items-center justify-center rounded-lg border bg-card text-muted-foreground">
            <LayoutDashboard className="size-5" />
          </span>
          <p className="text-sm text-muted-foreground">Nothing here yet.</p>
        </div>
      </div>
    </div>
  );
}
