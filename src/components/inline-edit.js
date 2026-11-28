'use client';

import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

// Edits a name in place. Enter or leaving the field saves; Esc cancels.
// Keys and pointer events stay inside, so the dock or sidebar underneath don't react to them.
export default function InlineEdit({ value, onSave, onCancel, placeholder, className, maxLength = 40 }) {
  const [text, setText] = useState(value);
  const done = useRef(false);
  const ref = useRef(null);

  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);

  const finish = (save) => {
    if (done.current) return;
    done.current = true;
    if (save && text.trim() !== value) onSave(text.trim());
    else onCancel();
  };

  return (
    <input
      ref={ref}
      value={text}
      maxLength={maxLength}
      placeholder={placeholder}
      aria-label="Name"
      spellCheck={false}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') { e.preventDefault(); finish(true); }
        if (e.key === 'Escape') { e.preventDefault(); finish(false); }
      }}
      onBlur={() => finish(true)}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      draggable={false}
      onDragStart={(e) => { e.preventDefault(); e.stopPropagation(); }}
      className={cn(
        'h-6 min-w-0 rounded-[5px] border border-ring bg-background px-1.5 text-xs text-foreground outline-none ring-2 ring-ring/30',
        className,
      )}
    />
  );
}
