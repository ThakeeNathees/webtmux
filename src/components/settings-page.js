'use client';

import { useEffect, useState } from 'react';
import { Check, Minus, Moon, Plus, RotateCcw, Sun } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import ShortcutEditor from './shortcut-editor';
import HookCards from './hook-cards';

function Section({ id, title, description, children }) {
  return (
    <section id={id} className="scroll-mt-6 rounded-xl border bg-card shadow-window">
      <header className="border-b px-5 py-3.5">
        <h2 className="text-sm font-semibold">{title}</h2>
        {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
      </header>
      <div className="divide-y">{children}</div>
    </section>
  );
}

// One setting: label and help on the left, the control on the right, the server's error below.
function Row({ label, help, error, onReset, children }) {
  return (
    <div className="px-5 py-3.5">
      <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-sm font-medium">
            {label}
            {onReset && (
              <button
                type="button"
                onClick={onReset}
                title="Reset to default"
                className="flex items-center gap-1 rounded px-1 text-[11px] font-normal text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <RotateCcw className="size-3" />
                Reset
              </button>
            )}
          </div>
          {help && <p className="mt-0.5 text-xs text-muted-foreground">{help}</p>}
        </div>
        <div className="max-w-full shrink-0">{children}</div>
      </div>
      {error && <p className="mt-2 text-xs text-destructive" role="alert">{error}</p>}
    </div>
  );
}

function Segmented({ value, options, onChange, label }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-lg border bg-muted/50 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => value !== o.value && onChange(o.value)}
          className={cn(
            'flex h-7 items-center gap-1.5 rounded-md px-3 text-xs transition-colors',
            value === o.value ? 'bg-background font-medium text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}

// A text or number field that saves when you press Enter or leave it, and keeps your draft on error.
function DraftInput({ value, onCommit, className, error, ...props }) {
  const [draft, setDraft] = useState(value ?? '');
  const [focused, setFocused] = useState(false);
  // Follow the saved value, except while typing or while the server refused the draft.
  useEffect(() => { if (!focused && !error) setDraft(value ?? ''); }, [value, focused, error]);
  const commit = () => { if (String(draft) !== String(value ?? '')) onCommit(draft); };
  return (
    <Input
      {...props}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onFocus={() => setFocused(true)}
      onBlur={() => { setFocused(false); commit(); }}
      aria-invalid={error ? true : undefined}
      onKeyDown={(e) => {
        if (e.key === 'Enter') { e.preventDefault(); commit(); }
        if (e.key === 'Escape') { setDraft(value ?? ''); e.currentTarget.blur(); }
      }}
      className={cn(
        'h-8 text-xs [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none',
        className,
      )}
    />
  );
}

function Stepper({ value, min, max, onChange, label }) {
  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        aria-label={`Decrease ${label}`}
        disabled={value <= min}
        onClick={() => onChange(value - 1)}
        className="flex size-8 items-center justify-center rounded-md border text-muted-foreground hover:bg-accent disabled:opacity-40"
      >
        <Minus className="size-3.5" />
      </button>
      <DraftInput
        type="number"
        min={min}
        max={max}
        value={value}
        aria-label={label}
        onCommit={(v) => onChange(Number(v))}
        className="w-14 text-center tabular-nums"
      />
      <button
        type="button"
        aria-label={`Increase ${label}`}
        disabled={value >= max}
        onClick={() => onChange(value + 1)}
        className="flex size-8 items-center justify-center rounded-md border text-muted-foreground hover:bg-accent disabled:opacity-40"
      >
        <Plus className="size-3.5" />
      </button>
    </div>
  );
}

function ThemeCard({ name, label, icon, active, onClick }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onClick}
      data-theme={name}
      className={cn(
        'group relative w-36 overflow-hidden rounded-lg border-2 text-left transition-colors',
        active ? 'border-primary' : 'border-transparent hover:border-border',
      )}
    >
      {/* A small preview drawn with that theme's own tokens. */}
      <div className="flex h-16 bg-background">
        <div className="w-8 border-r bg-sidebar" />
        <div className="flex-1 p-1.5">
          <div className="h-full rounded border bg-card p-1">
            <div className="h-full rounded-sm bg-term px-1 pt-0.5 font-mono text-[7px] leading-tight text-[var(--term-foreground)]">
              <span className="text-[var(--term-green)]">$</span> make
            </div>
          </div>
        </div>
      </div>
      <div className="flex items-center gap-1.5 border-t bg-card px-2 py-1.5 text-xs text-foreground">
        {icon}
        {label}
        {active && <Check className="ml-auto size-3.5 text-primary" />}
      </div>
    </button>
  );
}

export default function SettingsPage({ settings, defaults, onChange, phone = false }) {
  const [errors, setErrors] = useState({});
  if (!settings) return null;

  // Saves one key; the server's message shows under that field.
  const save = async (key, value) => {
    setErrors((e) => ({ ...e, [key]: '' }));
    try {
      await onChange({ [key]: value });
    } catch (err) {
      setErrors((e) => ({ ...e, [key]: err.message }));
    }
  };
  const reset = (key) => (defaults && settings[key] !== defaults[key] ? () => save(key, null) : undefined);

  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <div className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-5 sm:px-6 sm:py-8">
        <div className={phone ? 'hidden' : undefined}>
          <h1 className="text-lg font-semibold tracking-tight">Settings</h1>
          <p className="text-xs text-muted-foreground">Saved to ~/.config/web-tmux/settings.json.</p>
        </div>

        <Section title="General">
          <Row
            label="Memory alert"
            help="The memory indicator turns red when the whole machine uses more than this."
            error={errors.memoryThreshold}
            onReset={reset('memoryThreshold')}
          >
            <div className="flex items-center gap-2">
              <Stepper label="memory alert" value={settings.memoryThreshold} min={50} max={99} onChange={(v) => save('memoryThreshold', v)} />
              <span className="text-xs text-muted-foreground">%</span>
            </div>
          </Row>
        </Section>

        <Section title="Appearance">
          <Row label="Theme" help="Colors for the app and the terminals." error={errors.theme}>
            <div role="radiogroup" aria-label="Theme" className="flex gap-3">
              <ThemeCard name="dark" label="Dark" icon={<Moon className="size-3.5" />} active={settings.theme === 'dark'} onClick={() => save('theme', 'dark')} />
              <ThemeCard name="light" label="Light" icon={<Sun className="size-3.5" />} active={settings.theme === 'light'} onClick={() => save('theme', 'light')} />
            </div>
          </Row>
        </Section>

        <div className={phone ? 'hidden' : undefined}>
          <Section title="Windows" description="Floating size applies when you float a window or open a new floating terminal.">
            <Row
              label="New terminal"
              help="Split commands always open docked in the grid."
              error={errors.newTerminalPlacement}
              onReset={reset('newTerminalPlacement')}
            >
              <Segmented
                label="New terminal placement"
                value={settings.newTerminalPlacement}
                onChange={(v) => save('newTerminalPlacement', v)}
                options={[
                  { value: 'docked', label: 'Docked' },
                  { value: 'floating', label: 'Floating' },
                  { value: 'tab', label: 'Tab' },
                ]}
              />
            </Row>
            <Row label="Floating width" error={errors.floatingWidth} onReset={reset('floatingWidth')}>
              <div className="flex items-center gap-2">
                <DraftInput
                  error={errors.floatingWidth}
                  type="number"
                  min={320}
                  max={1600}
                  value={settings.floatingWidth}
                  aria-label="Floating window width"
                  onCommit={(v) => save('floatingWidth', Number(v))}
                  className="w-24 tabular-nums"
                />
                <span className="text-xs text-muted-foreground">px</span>
              </div>
            </Row>
            <Row label="Floating height" error={errors.floatingHeight} onReset={reset('floatingHeight')}>
              <div className="flex items-center gap-2">
                <DraftInput
                  error={errors.floatingHeight}
                  type="number"
                  min={200}
                  max={1200}
                  value={settings.floatingHeight}
                  aria-label="Floating window height"
                  onCommit={(v) => save('floatingHeight', Number(v))}
                  className="w-24 tabular-nums"
                />
                <span className="text-xs text-muted-foreground">px</span>
              </div>
            </Row>
          </Section>
        </div>

        <Section title="Terminal" description="Font and cursor apply right away. The rest applies to new terminals.">
          <Row
            label="Start directory"
            help="Where new terminals open when their group has no directory. Empty means your home directory."
            error={errors.startDir}
            onReset={reset('startDir')}
          >
            <DraftInput
              error={errors.startDir}
              value={settings.startDir}
              placeholder="~"
              aria-label="Start directory"
              spellCheck={false}
              onCommit={(v) => save('startDir', v.trim() || null)}
              className="w-64 max-w-full font-mono"
            />
          </Row>
          <Row label="Shell" help="Empty means $SHELL." error={errors.shell} onReset={reset('shell')}>
            <DraftInput
              error={errors.shell}
              value={settings.shell}
              placeholder="$SHELL"
              aria-label="Shell"
              spellCheck={false}
              onCommit={(v) => save('shell', v.trim() || null)}
              className="w-64 max-w-full font-mono"
            />
          </Row>
          <Row label="Font size" error={errors.fontSize} onReset={reset('fontSize')}>
            <Stepper label="font size" value={settings.fontSize} min={8} max={32} onChange={(v) => save('fontSize', v)} />
          </Row>
          <Row label="Cursor" error={errors.cursorStyle || errors.cursorBlink} onReset={reset('cursorStyle')}>
            <div className="flex flex-wrap items-center gap-4">
              <Segmented
                label="Cursor style"
                value={settings.cursorStyle}
                onChange={(v) => save('cursorStyle', v)}
                options={[
                  { value: 'block', label: 'Block' },
                  { value: 'bar', label: 'Bar' },
                  { value: 'underline', label: 'Underline' },
                ]}
              />
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <Switch checked={settings.cursorBlink} onCheckedChange={(v) => save('cursorBlink', v)} aria-label="Cursor blink" />
                Blink
              </label>
            </div>
          </Row>
          <Row label="Scrollback" help="Lines kept per terminal." error={errors.scrollback} onReset={reset('scrollback')}>
            <DraftInput
              error={errors.scrollback}
              type="number"
              min={100}
              max={100000}
              step={500}
              value={settings.scrollback}
              aria-label="Scrollback lines"
              onCommit={(v) => save('scrollback', Number(v))}
              className="w-28 tabular-nums"
            />
          </Row>
        </Section>

        <Section
          title="Agent hooks"
          description="Show when Claude Code or Cursor is working, done or needs you. Hooks run for every Claude Code or Cursor session on this machine, but only act inside webtmux windows."
        >
          <HookCards />
        </Section>

        <div className={phone ? 'hidden' : undefined}>
          <Section title="Shortcuts" description="Vim-style keys: the leader, then one key. Click a key to change it.">
            <ShortcutEditor settings={settings} save={save} errors={errors} />
          </Section>
        </div>
      </div>
    </div>
  );
}
