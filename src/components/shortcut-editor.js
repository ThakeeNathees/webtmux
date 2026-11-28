'use client';

import { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import keyDefaults from '@/lib/key-defaults';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';

const { ACTIONS, DEFAULT_BINDINGS, DEFAULT_LEADER, leaderLabel, leaderFromEvent } = keyDefaults;
const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'OS']);

// A key chip that records the next keypress when clicked. `data-key-recorder` tells the app's
// leader listener to stay out of the way while recording.
function Recorder({ label, display, recording, onStart, onKey, onCancel, invalid }) {
  return (
    <button
      type="button"
      data-key-recorder
      aria-label={recording ? `Press a key for ${label}` : `Change key for ${label}`}
      onClick={onStart}
      onBlur={() => recording && onCancel()}
      onKeyDown={(e) => {
        if (!recording) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.key === 'Escape') { onCancel(); return; }
        if (MODIFIER_KEYS.has(e.key)) return;
        onKey(e);
      }}
      className={cn(
        'min-w-12 rounded-md border px-2 py-1 font-mono text-xs transition-colors',
        recording ? 'border-primary bg-primary/10 text-primary' : 'bg-muted/50 hover:bg-accent',
        invalid && 'border-destructive text-destructive',
      )}
    >
      {recording ? 'press a key…' : display}
    </button>
  );
}

export default function ShortcutEditor({ settings, save, errors }) {
  const [recording, setRecording] = useState(null); // 'leader' | action
  const [warning, setWarning] = useState(null); // { target, text }
  const overrides = settings.bindings || {};
  const bindings = { ...DEFAULT_BINDINGS, ...overrides };

  const setBinding = (action, key) => {
    setRecording(null);
    const holder = Object.entries(bindings).find(([a, k]) => k === key && a !== action);
    if (holder) {
      setWarning({ target: action, text: `"${key}" is already used by ${keyDefaults.ACTION_LABELS[holder[0]]}.` });
      return;
    }
    setWarning(null);
    const next = { ...overrides, [action]: key };
    if (key === DEFAULT_BINDINGS[action]) delete next[action];
    save('bindings', next);
  };

  const resetBinding = (action) => {
    const next = { ...overrides };
    delete next[action];
    save('bindings', next);
  };

  return (
    <div className="divide-y">
      <div className="flex items-center justify-between gap-6 px-5 py-3.5">
        <div>
          <div className="text-sm font-medium">Leader</div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Press it, then one key from the list below. Pressing it twice sends it to the terminal.
          </p>
          {(errors.leader || warning?.target === 'leader') && (
            <p className="mt-1.5 text-xs text-destructive" role="alert">{errors.leader || warning.text}</p>
          )}
        </div>
        <div className="flex items-center gap-2">
          {settings.leader !== DEFAULT_LEADER && (
            <button type="button" title="Reset to default" onClick={() => save('leader', null)} className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground">
              <RotateCcw className="size-3.5" />
            </button>
          )}
          <Recorder
            label="leader"
            display={leaderLabel(settings.leader)}
            recording={recording === 'leader'}
            onStart={() => { setWarning(null); setRecording('leader'); }}
            onCancel={() => setRecording(null)}
            onKey={(e) => {
              const text = leaderFromEvent(e);
              setRecording(null);
              if (!text) {
                setWarning({ target: 'leader', text: 'Use a key with Ctrl, Alt or Meta, so ordinary typing is not taken.' });
                return;
              }
              setWarning(null);
              save('leader', text);
            }}
          />
        </div>
      </div>

      <div className="flex items-center justify-between gap-6 px-5 py-3.5">
        <div>
          <div className="text-sm font-medium">Key hint popup</div>
          <p className="mt-0.5 text-xs text-muted-foreground">After the leader, list the keys until you press one. Off: a small badge, and the leader times out after a second.</p>
        </div>
        <Switch checked={settings.keyHints !== false} onCheckedChange={(v) => save('keyHints', v)} aria-label="Key hint popup" />
      </div>

      <div className="flex items-center justify-between gap-6 px-5 py-3.5">
        <div>
          <div className="text-sm font-medium">Repeat focus moves</div>
          <p className="mt-0.5 text-xs text-muted-foreground">After a focus move, h j k l keep moving for a moment without the leader.</p>
        </div>
        <Switch checked={settings.focusRepeat} onCheckedChange={(v) => save('focusRepeat', v)} aria-label="Repeat focus moves" />
      </div>

      <div className="px-5 py-3.5">
        <div className="mb-2 flex items-center justify-between">
          <div className="text-sm font-medium">Keys after the leader</div>
          {Object.keys(overrides).length > 0 && (
            <Button variant="ghost" size="sm" className="h-7 gap-1 text-xs" onClick={() => save('bindings', null)}>
              <RotateCcw className="size-3" />
              Reset all
            </Button>
          )}
        </div>
        {errors.bindings && <p className="mb-2 text-xs text-destructive" role="alert">{errors.bindings}</p>}
        <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
          {ACTIONS.map(([action, , label]) => (
            <div key={action} className="flex items-center justify-between gap-3 py-1">
              <span className="truncate text-xs text-muted-foreground">{label}</span>
              <div className="flex items-center gap-1">
                {overrides[action] !== undefined && (
                  <button type="button" title="Reset to default" onClick={() => resetBinding(action)} className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground">
                    <RotateCcw className="size-3" />
                  </button>
                )}
                <Recorder
                  label={label}
                  display={bindings[action]}
                  recording={recording === action}
                  invalid={warning?.target === action}
                  onStart={() => { setWarning(null); setRecording(action); }}
                  onCancel={() => setRecording(null)}
                  onKey={(e) => {
                    if ([...e.key].length !== 1 || /\s/.test(e.key)) {
                      setRecording(null);
                      setWarning({ target: action, text: 'Use a single key (letter, digit or symbol).' });
                      return;
                    }
                    setBinding(action, e.key);
                  }}
                />
              </div>
            </div>
          ))}
        </div>
        {warning && warning.target !== 'leader' && <p className="mt-2 text-xs text-destructive" role="alert">{warning.text}</p>}
      </div>
    </div>
  );
}
