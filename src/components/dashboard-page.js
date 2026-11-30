'use client';

import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

function label(info) {
  if (!info.installed) return 'Not installed';
  if (info.state === 'Running') return info.online ? 'Connected' : 'Offline';
  if (info.state === 'NeedsLogin') return 'Needs login';
  if (info.state === 'NeedsMachineAuth') return 'Needs approval';
  if (info.state === 'Stopped') return 'Stopped';
  if (info.state === 'Starting') return 'Starting';
  if (info.state === 'unavailable') return 'Not running';
  return info.state || 'Unknown';
}

function Field({ name, value }) {
  if (!value) return null;
  return (
    <div className="flex items-baseline justify-between gap-4 px-5 py-3.5">
      <span className="text-sm text-muted-foreground">{name}</span>
      <span className="truncate font-mono text-sm">{value}</span>
    </div>
  );
}

function ShotZoom({ src, onClose }) {
  const box = useRef(null);
  const scaleRef = useRef(1);
  const pinch = useRef(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const el = box.current;
    const start = (e) => {
      if (e.touches.length !== 2) return;
      const dist = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      pinch.current = { dist, scale: scaleRef.current };
    };
    const move = (e) => {
      if (e.touches.length !== 2 || !pinch.current) return;
      e.preventDefault();
      const dist = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      const next = Math.min(5, Math.max(1, pinch.current.scale * (dist / pinch.current.dist)));
      scaleRef.current = next;
      setScale(next);
    };
    const end = () => { pinch.current = null; };
    el.addEventListener('touchstart', start);
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end);
    return () => {
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', end);
    };
  }, []);
  return (
    <div ref={box} className="fixed inset-0 z-50 overflow-auto bg-black" onClick={onClose}>
      <button type="button" className="fixed top-3 right-3 z-10 rounded-md bg-background px-3 py-2 text-sm font-medium" onClick={onClose}>
        Close
      </button>
      <img
        src={src}
        alt="Desktop screenshot"
        className="max-w-none"
        style={{ width: `${scale * 100}%` }}
        onClick={(e) => e.stopPropagation()}
      />
    </div>
  );
}

function accessText(remote) {
  if (!remote.allowed) return 'Blocked. webtmux only answers this machine.';
  if (remote.beyondTailnet) return 'Open to your tailnet or other allowed networks, after logging in.';
  if (remote.exposed) return 'Open to your tailnet only, after logging in.';
  return 'Closed. webtmux only listens on this machine.';
}

function SleepCard({ awake, onAwake }) {
  const [asking, setAsking] = useState(null); // the value being confirmed: true, false or null
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  if (!awake?.supported) return null;

  const change = async (next) => {
    setAsking(null);
    setBusy(true);
    setMessage('');
    try {
      const res = await onAwake(next);
      if (res?.error) setMessage(res.error);
    } catch (err) {
      setMessage(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-xl border bg-card shadow-window">
      <header className="flex items-center justify-between gap-4 px-5 py-3.5">
        <div>
          <h2 className="text-sm font-semibold">Keep awake</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {awake.on ? 'This machine never sleeps, so it stays reachable.' : 'This machine can sleep, and is unreachable while it does.'}
          </p>
        </div>
        <Switch aria-label="Keep awake" checked={awake.on} disabled={busy} onCheckedChange={(next) => setAsking(next)} />
      </header>
      {message && <p className="border-t px-5 py-3.5 text-xs text-destructive" role="alert">{message}</p>}
      <AlertDialog open={asking !== null} onOpenChange={(open) => { if (!open) setAsking(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{asking ? 'Keep this machine awake?' : 'Let this machine sleep?'}</AlertDialogTitle>
            <AlertDialogDescription>
              {asking
                ? 'Suspend and hibernate are disabled, and closing the lid locks the screen. The battery drains if it is unplugged.'
                : 'If the lid is closed, it may sleep right away. You cannot reach it or switch this back until someone wakes it.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant={asking ? 'default' : 'destructive'} onClick={() => change(asking)}>
              {asking ? 'Keep awake' : 'Allow sleep'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

export default function DashboardPage({ tailscale, remote, onRemote, awake, onAwake, phone = false }) {
  const [asking, setAsking] = useState(null); // the value being confirmed: true, false or null
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [shot, setShot] = useState('');
  const [zoom, setZoom] = useState(false);
  const [shooting, setShooting] = useState(false);
  const [shotError, setShotError] = useState('');
  const [port, setPort] = useState('');
  useEffect(() => { setPort(window.location.port || '8787'); }, []);
  useEffect(() => () => { if (shot) URL.revokeObjectURL(shot); }, [shot]);

  const shoot = async () => {
    setShooting(true);
    setShotError('');
    try {
      const res = await fetch('/api/screenshot', { method: 'POST' });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'screenshot failed');
      }
      const url = URL.createObjectURL(await res.blob());
      setShot((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
    } catch (err) {
      setShotError(err.message);
    } finally {
      setShooting(false);
    }
  };
  const connected = tailscale?.state === 'Running' || tailscale?.state === 'Starting';
  // On while anything is still reachable, so it can always be switched off.
  const on = Boolean(remote?.exposed || connected);
  const up = remote?.exposed && tailscale?.installed && tailscale.state === 'Running' && tailscale.online && tailscale.ip && port;

  const change = async (next) => {
    setAsking(null);
    setBusy(true);
    setMessage('');
    try {
      const res = await onRemote(next);
      if (res?.pending) setMessage('Turning off. This device will disconnect now.');
      else if (res?.error) setMessage(res.error);
    } catch (err) {
      setMessage(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <div className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-5 sm:px-6 sm:py-8">
        <div className={phone ? 'hidden' : undefined}>
          <h1 className="text-lg font-semibold tracking-tight">Dashboard</h1>
          <p className="text-xs text-muted-foreground">This machine, from the network.</p>
        </div>

        <section className="rounded-xl border bg-card shadow-window">
          <header className="flex items-center justify-between gap-4 border-b px-5 py-3.5">
            <div>
              <h2 className="text-sm font-semibold">Tailscale</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">{tailscale ? label(tailscale) : 'Loading'}</p>
            </div>
            {tailscale && remote && (
              <Switch
                aria-label="Connection for other devices"
                checked={on}
                disabled={busy}
                onCheckedChange={(next) => setAsking(next)}
              />
            )}
          </header>
          {remote && (
            <div className="border-b px-5 py-3.5">
              <p className="text-sm">{accessText(remote)}</p>
              {!remote.allowed && connected && (
                <p className="mt-1 text-xs text-muted-foreground">Tailscale is still connected. Switch off to disconnect it.</p>
              )}
              {message && <p className="mt-1 break-words text-xs text-destructive" role="alert">{message}</p>}
            </div>
          )}
          {tailscale && !tailscale.installed && (
            <p className="px-5 py-3.5 text-sm text-muted-foreground">Run scripts/setup-tailscale.sh to install it.</p>
          )}
          {tailscale?.installed && (
            <div className="divide-y">
              <Field name="Address" value={tailscale.ip} />
              <Field name="Name" value={tailscale.dns || tailscale.hostname} />
              <Field name="Open on your phone" value={up ? `http://${tailscale.ip}:${port}` : ''} />
              <div className="px-5 py-3.5">
                <div className="text-sm font-medium">Other devices</div>
                {tailscale.peers?.length ? (
                  <ul className="mt-2 grid gap-1.5">
                    {tailscale.peers.map((peer) => (
                      <li key={peer.ip || peer.dns || peer.hostname} className="flex items-center gap-2 text-sm">
                        <span className={cn('size-1.5 shrink-0 rounded-full', peer.online ? 'bg-primary' : 'bg-muted-foreground')} />
                        <span className="min-w-0 truncate">{peer.hostname || peer.dns}</span>
                        {peer.os && <span className="text-xs text-muted-foreground">{peer.os}</span>}
                        <span className="ml-auto shrink-0 font-mono text-xs text-muted-foreground">{peer.ip}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-xs text-muted-foreground">No other devices on this tailnet.</p>
                )}
              </div>
            </div>
          )}
        </section>

        <SleepCard awake={awake} onAwake={onAwake} />

        <section className="overflow-hidden rounded-xl border bg-card shadow-window">
          <header className="border-b px-5 py-3.5">
            <h2 className="text-sm font-semibold">Desktop</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">A still of this screen. Tap the picture to zoom, and pinch with two fingers.</p>
          </header>
          <Button type="button" className="h-11 w-full rounded-none" disabled={shooting} onClick={shoot}>
            {shooting ? 'Taking screenshot…' : 'Take screenshot'}
          </Button>
          {shotError && <p className="px-5 py-2 text-xs text-destructive" role="alert">{shotError}</p>}
          {shot && (
            <>
              <button type="button" className="block w-full" aria-label="Zoom screenshot" onClick={() => setZoom(true)}>
                <img src={shot} alt="Desktop screenshot" className="w-full" />
              </button>
              <div className="p-3">
                <Button
                  type="button"
                  variant="outline"
                  className="h-11 w-full rounded-md"
                  onClick={() => { setZoom(false); setShot((prev) => { if (prev) URL.revokeObjectURL(prev); return ''; }); }}
                >
                  Clear
                </Button>
              </div>
            </>
          )}
          {zoom && shot && <ShotZoom src={shot} onClose={() => setZoom(false)} />}
        </section>
      </div>

      <AlertDialog open={asking !== null} onOpenChange={(open) => { if (!open) setAsking(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{asking ? 'Turn the connection on?' : 'Turn the connection off?'}</AlertDialogTitle>
            <AlertDialogDescription>
              {asking
                ? 'Tailscale connects, and webtmux accepts devices on your tailnet again if it was installed with network access, plus any other networks you allowed.'
                : 'Tailscale disconnects this whole machine, not just webtmux. webtmux stops accepting other devices and logs them out. If you are on one of them, you will lose access. Turn it on again from this machine.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant={asking ? 'default' : 'destructive'} onClick={() => change(asking)}>
              {asking ? 'Turn on' : 'Turn off'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
