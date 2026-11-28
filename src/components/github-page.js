'use client';

import { useEffect, useRef, useState } from 'react';
import { CircleAlert, CircleDot, ExternalLink, FolderGit2, Loader2, Search, SquareTerminal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

async function call(path, opts) {
  const res = await fetch(path, opts);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || 'request failed');
  return body;
}

const ago = (iso) => {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 86400 * 30) return `${Math.round(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString();
};

function Label({ name, color }) {
  const hex = /^[0-9a-f]{6}$/i.test(color || '') ? `#${color}` : '#8b949e';
  return (
    <span
      className="rounded-full border px-1.5 py-px text-[10.5px] leading-tight"
      style={{ borderColor: `${hex}80`, backgroundColor: `${hex}26`, color: 'var(--foreground)' }}
    >
      {name}
    </span>
  );
}

function Notice({ icon, title, text, action }) {
  return (
    <div className="mx-auto mt-16 flex max-w-md flex-col items-center gap-3 text-center">
      <span className="flex size-10 items-center justify-center rounded-lg border bg-card text-muted-foreground">{icon}</span>
      <h2 className="text-sm font-semibold">{title}</h2>
      <p className="text-sm text-muted-foreground">{text}</p>
      {action}
    </div>
  );
}

// Open issues of the repositories added in Settings, and a group to work on one.
export default function GitHubPage({ repos, groups, onOpenGroup, onCreated, onOpenSettings }) {
  const [status, setStatus] = useState(null);
  const [repo, setRepo] = useState(repos[0]?.repo || null);
  const [search, setSearch] = useState('');
  const [issues, setIssues] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [working, setWorking] = useState(null); // issue number being turned into a group
  const gen = useRef(0);

  useEffect(() => { call('/api/github/status').then(setStatus).catch((e) => setError(e.message)); }, []);
  useEffect(() => {
    if (!repos.some((r) => r.repo === repo)) setRepo(repos[0]?.repo || null);
  }, [repos, repo]);

  // Issues for the selected repo, refetched as the search settles.
  useEffect(() => {
    if (!repo || !status?.signedIn) return undefined;
    const my = ++gen.current;
    setLoading(true);
    const timer = setTimeout(() => {
      call(`/api/github/issues?repo=${encodeURIComponent(repo)}&search=${encodeURIComponent(search)}`)
        .then((b) => { if (my === gen.current) { setIssues(b.issues); setError(''); } })
        .catch((e) => { if (my === gen.current) { setIssues([]); setError(e.message); } })
        .finally(() => { if (my === gen.current) setLoading(false); });
    }, search ? 300 : 0);
    return () => clearTimeout(timer);
  }, [repo, search, status?.signedIn]);

  const groupFor = (number) => groups.find((g) => g.issue && g.issue.repo.toLowerCase() === String(repo).toLowerCase() && g.issue.number === number);

  const work = async (issue) => {
    setWorking(issue.number);
    setError('');
    try {
      const g = await call('/api/github/issue-group', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ repo, number: issue.number }),
      });
      await onCreated(g);
    } catch (e) {
      setError(e.message);
    } finally {
      setWorking(null);
    }
  };

  let body;
  if (!status) {
    body = <div className="mt-16 flex justify-center"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>;
  } else if (!status.installed || !status.signedIn) {
    body = <Notice icon={<CircleAlert className="size-5" />} title={status.installed ? 'gh is signed out' : 'gh is not installed'} text={status.message} />;
  } else if (!repos.length) {
    body = (
      <Notice
        icon={<FolderGit2 className="size-5" />}
        title="No repositories yet"
        text="Add a GitHub repository and the folder where you keep it. Groups made from its issues start in that folder."
        action={<Button size="sm" onClick={onOpenSettings}>Add a repository</Button>}
      />
    );
  } else {
    body = (
      <>
        <div className="flex flex-wrap items-center gap-3">
          {repos.length > 1 ? (
            <div role="tablist" aria-label="Repository" className="flex flex-wrap rounded-lg border bg-muted/50 p-0.5">
              {repos.map((r) => (
                <button
                  key={r.repo}
                  type="button"
                  role="tab"
                  aria-selected={r.repo === repo}
                  onClick={() => { setRepo(r.repo); setIssues(null); }}
                  className={cn('h-7 rounded-md px-3 text-xs', r.repo === repo ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground hover:text-foreground')}
                >
                  {r.repo}
                </button>
              ))}
            </div>
          ) : (
            <span className="text-sm font-medium">{repo}</span>
          )}
          <div className="relative ml-auto w-72">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search open issues"
              aria-label="Search issues"
              className="h-8 pl-8 text-xs"
            />
          </div>
        </div>
        {error && <p className="mt-3 text-xs text-destructive" role="alert">{error}</p>}
        <div className="mt-4 overflow-hidden rounded-xl border bg-card shadow-window">
          {issues === null || (loading && !issues.length) ? (
            <div className="flex justify-center p-8"><Loader2 className="size-4 animate-spin text-muted-foreground" /></div>
          ) : !issues.length ? (
            <p className="p-8 text-center text-sm text-muted-foreground">{search ? 'No open issues match.' : 'No open issues.'}</p>
          ) : (
            <ul className={cn('divide-y', loading && 'opacity-60')}>
              {issues.map((issue) => {
                const g = groupFor(issue.number);
                return (
                  <li key={issue.number} className="flex items-start gap-3 px-4 py-3">
                    <CircleDot className="mt-0.5 size-4 shrink-0 text-emerald-500" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-medium">{issue.title}</span>
                        {issue.labels.map((l) => <Label key={l.name} {...l} />)}
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        #{issue.number}{issue.author ? ` by ${issue.author}` : ''} · updated {ago(issue.updatedAt)}
                      </p>
                    </div>
                    <a
                      href={issue.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Open on GitHub"
                      className="mt-0.5 rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                    >
                      <ExternalLink className="size-3.5" />
                    </a>
                    {g ? (
                      <Button size="sm" variant="outline" className="h-7 gap-1 text-xs" onClick={() => onOpenGroup(g.id)}>
                        <SquareTerminal className="size-3.5" />
                        Open group
                      </Button>
                    ) : (
                      <Button size="sm" className="h-7 gap-1 text-xs" disabled={working !== null} onClick={() => work(issue)}>
                        {working === issue.number ? <Loader2 className="size-3.5 animate-spin" /> : <SquareTerminal className="size-3.5" />}
                        Work on this
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </>
    );
  }

  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <div className="mx-auto max-w-3xl px-6 py-8">{body}</div>
    </div>
  );
}
