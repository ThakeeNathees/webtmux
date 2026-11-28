'use client';

import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// GitHub repositories and the local folder of each. Edited as a list and saved together, because
// the server checks the whole list (names, folders, duplicates).
export default function RepoEditor({ repos, save, error }) {
  const [rows, setRows] = useState(repos.length ? repos : [{ repo: '', dir: '' }]);
  const [saving, setSaving] = useState(false);
  // Follow the saved list only when it really changes; polling hands over a new array every time.
  const savedKey = JSON.stringify(repos);
  useEffect(() => { setRows(repos.length ? repos : [{ repo: '', dir: '' }]); }, [savedKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const filled = rows.filter((r) => r.repo.trim() || r.dir.trim());
  const dirty = !same(filled, repos);
  const set = (i, key, value) => setRows((rs) => rs.map((r, n) => (n === i ? { ...r, [key]: value } : r)));

  return (
    <div className="grid gap-2 px-5 py-4">
      <div className="grid grid-cols-[1fr_1.4fr_auto] gap-2 text-[11px] font-medium text-muted-foreground">
        <span>Repository</span>
        <span>Local folder</span>
        <span className="w-8" />
      </div>
      {rows.map((r, i) => (
        // eslint-disable-next-line react/no-array-index-key
        <div key={i} className="grid grid-cols-[1fr_1.4fr_auto] gap-2">
          <Input value={r.repo} onChange={(e) => set(i, 'repo', e.target.value)} placeholder="owner/name" aria-label="Repository" className="h-8 font-mono text-xs" spellCheck={false} autoComplete="off" />
          <Input value={r.dir} onChange={(e) => set(i, 'dir', e.target.value)} placeholder="~/projects/name" aria-label="Local folder" className="h-8 font-mono text-xs" spellCheck={false} autoComplete="off" />
          <Button variant="ghost" size="icon" className="size-8 text-muted-foreground" aria-label="Remove repository" onClick={() => setRows((rs) => rs.filter((_, n) => n !== i))}>
            <Trash2 className="size-3.5" />
          </Button>
        </div>
      ))}
      {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
      <div className="mt-1 flex items-center gap-2">
        <Button variant="outline" size="sm" className="h-7 gap-1 text-xs" onClick={() => setRows((rs) => [...rs, { repo: '', dir: '' }])}>
          <Plus className="size-3.5" />
          Add repository
        </Button>
        {dirty && (
          <Button
            size="sm"
            className="ml-auto h-7 text-xs"
            disabled={saving}
            onClick={async () => { setSaving(true); await save('repos', filled.map((r) => ({ repo: r.repo.trim(), dir: r.dir.trim() }))); setSaving(false); }}
          >
            Save repositories
          </Button>
        )}
      </div>
    </div>
  );
}
