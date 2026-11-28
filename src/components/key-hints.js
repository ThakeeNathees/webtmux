'use client';

import keyDefaults from '@/lib/key-defaults';

const { DEFAULT_BINDINGS, leaderLabel } = keyDefaults;

// Rows like the table in docs/ui-redesign.md section 4, built from the current bindings so custom
// keys show. Keys that belong together (h j k l, 1-9) share a row.
function rows(bindings) {
  const b = { ...DEFAULT_BINDINGS, ...(bindings || {}) };
  const digits = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => b[`group${n}`]);
  const isRange = digits.join('') === '123456789';
  return [
    [[b.focusLeft, b.focusDown, b.focusUp, b.focusRight].join(' '), 'Move focus'],
    [[b.moveLeft, b.moveDown, b.moveUp, b.moveRight].join(' '), 'Move window'],
    [isRange ? '1-9' : digits.join(' '), 'Jump to group'],
    [b.newTerminal, 'New terminal'],
    [`${b.splitRight} / ${b.splitBelow}`, 'Split right / below'],
    [b.close, 'Close window'],
    [b.maximize, 'Maximize or restore'],
    [b.palette, 'Command palette'],
  ];
}

// Shown after the leader until a key or Esc. Floats over the terminals: no pointer events, no
// focus, no layout change.
export default function KeyHints({ leader, bindings }) {
  return (
    <div
      role="status"
      aria-label="Leader key: press one of these keys"
      className="pointer-events-none fixed bottom-4 right-4 z-50 w-72 overflow-hidden rounded-xl border bg-popover/95 text-popover-foreground shadow-xl backdrop-blur animate-in fade-in-0 slide-in-from-bottom-2"
    >
      <div className="flex items-center gap-2 border-b px-3 py-2 text-xs">
        <span className="size-1.5 animate-pulse rounded-full bg-primary" />
        <span className="font-medium">Leader</span>
        <kbd className="ml-auto rounded border bg-muted px-1.5 font-mono text-[11px]">{leaderLabel(leader)}</kbd>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 px-3 py-2.5 text-xs">
        {rows(bindings).map(([keys, label]) => (
          <div key={label} className="contents">
            <dt className="whitespace-pre font-mono text-primary">{keys}</dt>
            <dd className="text-muted-foreground">{label}</dd>
          </div>
        ))}
      </dl>
      <div className="border-t px-3 py-1.5 text-[11px] text-muted-foreground">Esc to cancel</div>
    </div>
  );
}
