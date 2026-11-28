'use strict';

// GitHub through the `gh` CLI: is it installed and signed in, open issues of the repos the owner
// added in Settings, and a group to work on an issue. web-tmux creates no branches or worktrees and
// sends nothing to an agent (docs/ui-redesign.md section 6).
//
// gh always runs with an argument array (never a shell), so search text can't become a command.

const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const TIMEOUT_MS = 15000;
const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

function gh(args, timeout = TIMEOUT_MS) {
  return new Promise((resolve) => {
    execFile('gh', args, { timeout, maxBuffer: 4 * 1024 * 1024, env: { ...process.env, GH_PROMPT_DISABLED: '1', NO_COLOR: '1' } },
      (err, stdout, stderr) => {
        if (err && err.code === 'ENOENT') resolve({ missing: true });
        else resolve({ ok: !err, stdout: String(stdout || ''), stderr: String(stderr || ''), timedOut: !!(err && err.killed) });
      });
  });
}

// { installed, signedIn, user, message }
async function status() {
  const version = await gh(['--version'], 5000);
  if (version.missing) {
    return { installed: false, signedIn: false, message: 'The GitHub CLI (gh) is not installed. Install it from https://cli.github.com, then run gh auth login.' };
  }
  const auth = await gh(['auth', 'status', '--hostname', 'github.com'], 8000);
  const text = `${auth.stdout}\n${auth.stderr}`;
  // gh exits 1 when any account on the host is bad, even if the active one is logged in.
  const user = (text.match(/Logged in to github\.com account (\S+)/) || text.match(/Logged in to github\.com as (\S+)/) || [])[1] || null;
  const ver = (version.stdout.match(/gh version (\S+)/) || [])[1] || null;
  if (user || auth.ok) return { installed: true, signedIn: true, user, version: ver };
  return { installed: true, signedIn: false, message: 'gh is not signed in to github.com. Run gh auth login in a terminal.' };
}

function checkRepos(value) {
  if (value === null) return { value: [] };
  if (!Array.isArray(value) || value.length > 50) return { error: 'repositories must be a list (at most 50)' };
  const out = [];
  const seen = new Set();
  for (const r of value) {
    if (!r || typeof r !== 'object') return { error: 'each repository needs a name and a directory' };
    const repo = String(r.repo || '').trim().replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, '');
    if (!REPO_RE.test(repo)) return { error: `"${r.repo}" is not owner/name` };
    if (seen.has(repo.toLowerCase())) return { error: `${repo} is listed twice` };
    seen.add(repo.toLowerCase());
    const dir = String(r.dir || '').trim();
    if (!dir || !(path.isAbsolute(dir) || dir.startsWith('~/'))) return { error: `${repo}: the directory must be an absolute path` };
    const real = dir.startsWith('~/') ? path.join(require('os').homedir(), dir.slice(2)) : dir;
    try {
      if (!fs.statSync(real).isDirectory()) throw new Error();
    } catch (_) {
      return { error: `${repo}: directory not found` };
    }
    out.push({ repo, dir });
  }
  return { value: out };
}

function findRepo(repos, repo) {
  return (repos || []).find((r) => r.repo.toLowerCase() === String(repo || '').toLowerCase()) || null;
}

// Open issues of a configured repo, newest activity first.
async function issues(repos, repo, search) {
  const entry = findRepo(repos, repo);
  if (!entry) return { status: 404, body: { error: 'add this repository in Settings first' } };
  const args = ['issue', 'list', '-R', entry.repo, '--state', 'open', '--limit', '100',
    '--json', 'number,title,labels,updatedAt,url,author'];
  const q = String(search || '').trim().slice(0, 200);
  if (q) args.push('--search', q);
  const r = await gh(args);
  if (r.missing) return { status: 503, body: { error: 'gh is not installed' } };
  if (!r.ok) {
    const msg = (r.stderr || '').trim().split('\n')[0] || (r.timedOut ? 'gh timed out' : 'gh failed');
    return { status: 502, body: { error: msg.slice(0, 300) } };
  }
  let list;
  try { list = JSON.parse(r.stdout || '[]'); } catch (_) { return { status: 502, body: { error: 'unexpected gh output' } }; }
  return {
    status: 200,
    body: {
      repo: entry.repo,
      issues: list.map((i) => ({
        number: i.number,
        title: i.title,
        url: i.url,
        updatedAt: i.updatedAt,
        author: i.author && i.author.login,
        labels: (i.labels || []).map((l) => ({ name: l.name, color: l.color })),
      })),
    },
  };
}

// "#123 Fix the thing" within the 40-character group name limit.
function groupNameFor(number, title) {
  const name = `#${number} ${String(title || '').replace(/[\u0000-\u001f]/g, ' ').trim()}`;
  return name.length <= 40 ? name : `${name.slice(0, 39).trimEnd()}…`;
}

async function issueTitle(repo, number) {
  const r = await gh(['issue', 'view', String(number), '-R', repo, '--json', 'number,title,url']);
  if (r.missing) return { error: 'gh is not installed', status: 503 };
  if (!r.ok) return { error: (r.stderr || 'gh failed').trim().split('\n')[0].slice(0, 300), status: 502 };
  try { return { issue: JSON.parse(r.stdout) }; } catch (_) { return { error: 'unexpected gh output', status: 502 }; }
}

module.exports = { status, issues, checkRepos, findRepo, groupNameFor, issueTitle };
