'use client';

import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';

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

export default function DashboardPage({ tailscale, phone = false }) {
  const [port, setPort] = useState('');
  useEffect(() => { setPort(window.location.port || '8787'); }, []);
  const up = tailscale?.installed && tailscale.state === 'Running' && tailscale.online && tailscale.ip && port;
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <div className="mx-auto flex max-w-2xl flex-col gap-6 px-4 py-5 sm:px-6 sm:py-8">
        <div className={phone ? 'hidden' : undefined}>
          <h1 className="text-lg font-semibold tracking-tight">Dashboard</h1>
          <p className="text-xs text-muted-foreground">This machine, from the network.</p>
        </div>

        <section className="rounded-xl border bg-card shadow-window">
          <header className="border-b px-5 py-3.5">
            <h2 className="text-sm font-semibold">Tailscale</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">{tailscale ? label(tailscale) : 'Loading'}</p>
          </header>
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
      </div>
    </div>
  );
}
