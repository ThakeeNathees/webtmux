'use client';

import { Loader2, TriangleAlert } from 'lucide-react';
import { cn } from '@/lib/utils';

// Agent states from the hook script, most urgent first (a group shows its most urgent window).
export const URGENCY = ['needs', 'error', 'done', 'working'];

export const STATE_LABEL = {
  needs: 'Needs you',
  error: 'Error',
  done: 'Done',
  working: 'Working',
};

export function mostUrgent(states) {
  for (const s of URGENCY) if (states.includes(s)) return s;
  return 'idle';
}

// Done: red dot. Needs you: amber pulsing dot. Error: warning icon. Working: small spinner. Idle: nothing.
export default function StatusIndicator({ state, className }) {
  if (!state || state === 'idle') return null;
  const label = STATE_LABEL[state];
  if (state === 'working') {
    return <Loader2 aria-label={label} className={cn('size-3 shrink-0 animate-spin text-muted-foreground', className)} />;
  }
  if (state === 'error') {
    return <TriangleAlert aria-label={label} className={cn('size-3.5 shrink-0 text-amber-500', className)} />;
  }
  return (
    <span role="img" aria-label={label} title={label} className={cn('relative flex size-2 shrink-0', className)}>
      {state === 'needs' && <span className="absolute inline-flex size-full animate-ping rounded-full bg-amber-400 opacity-75" />}
      <span className={cn('relative inline-flex size-2 rounded-full', state === 'needs' ? 'bg-amber-400' : 'bg-red-500')} />
    </span>
  );
}
