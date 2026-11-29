'use client';

import { useCallback, useEffect, useState } from 'react';
import { Check, CircleAlert, Loader2, Plug } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

async function call(path, method = 'GET') {
  const res = await fetch(path, { method, headers: { 'content-type': 'application/json' } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || 'request failed');
  return body;
}

// Line diff (longest common subsequence), enough for a settings file of a few hundred lines.
function diffLines(before, after) {
  const a = before ? before.replace(/\n$/, '').split('\n') : [];
  const b = after.replace(/\n$/, '').split('\n');
  const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const out = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { out.push([' ', a[i]]); i += 1; j += 1; }
    else if (j < b.length && (i >= a.length || dp[i][j + 1] >= dp[i + 1][j])) { out.push(['+', b[j]]); j += 1; }
    else { out.push(['-', a[i]]); i += 1; }
  }
  return out;
}

const ago = (sec) => {
  const s = Math.max(0, Math.round(Date.now() / 1000 - sec));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
};

function Preview({ preview, busy, onConfirm, onClose }) {
  const lines = preview ? diffLines(preview.normalized ?? preview.before, preview.after) : [];
  const changed = lines.filter(([k]) => k !== ' ').length;
  return (
    <Dialog open={!!preview} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{preview?.action === 'remove' ? 'Remove' : 'Install'} {preview?.label} hooks?</DialogTitle>
          <DialogDescription>
            {preview?.action === 'remove'
              ? 'Only the webtmux entries are removed. Your other hooks and settings stay as they are.'
              : 'webtmux adds entries that call its own script. Your other hooks and settings stay as they are, and a backup is kept.'}
            {' '}<span className="font-mono">{preview?.file}</span>
          </DialogDescription>
        </DialogHeader>
        <pre className="max-h-80 overflow-auto rounded-md border bg-muted/40 py-2 font-mono text-[11px] leading-relaxed">
          {lines.map(([kind, text], n) => (
            <div
              key={n}
              className={cn(
                'whitespace-pre px-3',
                kind === '+' && 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
                kind === '-' && 'bg-red-500/15 text-red-600 dark:text-red-400',
                kind === ' ' && 'text-muted-foreground',
              )}
            >
              {kind} {text}
            </div>
          ))}
        </pre>
        <p className="text-xs text-muted-foreground">
          {changed} line{changed === 1 ? '' : 's'} change.
          {preview?.reformatted && ' The file is also rewritten with 2-space indentation.'}
        </p>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant={preview?.action === 'remove' ? 'destructive' : 'default'} disabled={busy} onClick={onConfirm}>
            {busy && <Loader2 className="size-4 animate-spin" />}
            {preview?.action === 'remove' ? 'Remove hooks' : 'Install hooks'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Install or remove each agent's hooks. Install and remove always show what changes first.
export default function HookCards({ compact = false }) {
  const [agents, setAgents] = useState(null);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(() => {
    call('/api/hooks').then((b) => setAgents(b.agents)).catch((e) => setError(e.message));
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  const open = async (agent, action) => {
    setError('');
    try {
      const p = await call(`/api/hooks/${agent.agent}/preview?action=${action}`);
      setPreview({ ...p, label: agent.label });
    } catch (e) {
      setError(e.message);
    }
  };

  const confirm = async () => {
    setBusy(true);
    try {
      await call(`/api/hooks/${preview.agent}/${preview.action}`, 'POST');
      setPreview(null);
      refresh();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  if (!agents) {
    return <div className="px-5 py-4 text-xs text-muted-foreground">{error || 'Loading…'}</div>;
  }
  return (
    <div className={cn('grid grid-cols-1 gap-3', compact ? '' : 'p-5 sm:grid-cols-2')}>
      {agents.map((a) => (
        <div key={a.agent} className="flex min-w-0 flex-col gap-2 rounded-lg border bg-background/50 p-3.5">
          <div className="flex items-center gap-2">
            <Plug className="size-4 text-muted-foreground" />
            <span className="text-sm font-medium">{a.label}</span>
            {a.installed && (
              <span className="ml-auto flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] text-emerald-600 dark:text-emerald-400">
                <Check className="size-3" />
                Installed
              </span>
            )}
          </div>
          <p className="truncate font-mono text-[11px] text-muted-foreground" title={a.file}>{a.file}</p>
          {a.error && (
            <p className="flex items-start gap-1.5 text-xs text-destructive">
              <CircleAlert className="mt-px size-3.5 shrink-0" />
              {a.error}
            </p>
          )}
          {a.installed && (
            <p className="text-xs text-muted-foreground">
              {a.lastEvent ? `Last event ${ago(a.lastEvent)}` : 'No events yet. Agents already running pick up hooks after they restart.'}
              {!a.scriptReady && ' · hook script missing; reinstall'}
            </p>
          )}
          <div className="mt-auto flex gap-2 pt-1">
            {!a.installed && (
              <Button size="sm" disabled={!!a.error} onClick={() => open(a, 'install')}>Install…</Button>
            )}
            {a.installed && (
              <Button size="sm" variant="outline" disabled={!!a.error} onClick={() => open(a, 'remove')}>Remove…</Button>
            )}
          </div>
        </div>
      ))}
      {error && <p className="text-xs text-destructive sm:col-span-2" role="alert">{error}</p>}
      <Preview preview={preview} busy={busy} onConfirm={confirm} onClose={() => setPreview(null)} />
    </div>
  );
}
