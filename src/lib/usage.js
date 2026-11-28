'use strict';

// Memory and CPU readings: the whole machine, and each group (every process started under its
// terminals). Sampled on a timer and cached; requests only read the cache.
//
// Linux reads /proc directly. Elsewhere (macOS) it falls back to os.totalmem/freemem and `ps`,
// marked `approximate`: untested, see docs/ui-redesign.md.

const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');

const SAMPLE_MS = Number(process.env.WEB_TMUX_USAGE_MS) || 5000;
const HAS_PROC = fs.existsSync('/proc/meminfo');

const u = globalThis.__webTmuxUsage || (globalThis.__webTmuxUsage = {
  timer: null,
  last: null, // { at, ticks: Map<pid, ticks> }
  snapshot: { at: 0, machine: null, groups: {}, sessions: {} },
});

let clkTck = 0;
function ticksPerSecond() {
  if (!clkTck) {
    const r = spawnSync('getconf', ['CLK_TCK'], { encoding: 'utf8', timeout: 2000 });
    clkTck = Number((r.stdout || '').trim()) || 100;
  }
  return clkTck;
}

// --- Machine -------------------------------------------------------------------------------

function machineMemory() {
  if (HAS_PROC) {
    const kb = {};
    for (const line of fs.readFileSync('/proc/meminfo', 'utf8').split('\n')) {
      const m = line.match(/^(\w+):\s+(\d+)/);
      if (m) kb[m[1]] = Number(m[2]);
    }
    const total = kb.MemTotal * 1024;
    // MemAvailable is what `free` reports as available; older kernels lack it.
    const available = (kb.MemAvailable ?? (kb.MemFree + (kb.Buffers || 0) + (kb.Cached || 0))) * 1024;
    const swapTotal = (kb.SwapTotal || 0) * 1024;
    const swapUsed = swapTotal - (kb.SwapFree || 0) * 1024;
    return { total, used: total - available, available, swapTotal, swapUsed, percent: pct(total - available, total) };
  }
  const total = os.totalmem();
  const available = os.freemem();
  return { total, used: total - available, available, swapTotal: 0, swapUsed: 0, percent: pct(total - available, total), approximate: true };
}

const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);

// --- Processes -----------------------------------------------------------------------------

// Every process: pid → { ppid, ticks (utime+stime), start (ticks after boot) }.
function procTable() {
  const table = new Map();
  if (HAS_PROC) {
    for (const name of fs.readdirSync('/proc')) {
      if (!/^\d+$/.test(name)) continue;
      let stat;
      try { stat = fs.readFileSync(`/proc/${name}/stat`, 'utf8'); } catch (_) { continue; }
      // The command name is in parentheses and may contain spaces; fields follow the last ')'.
      const f = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
      table.set(Number(name), { ppid: Number(f[1]), ticks: Number(f[11]) + Number(f[12]), start: Number(f[19]) });
    }
    return table;
  }
  const r = spawnSync('ps', ['-A', '-o', 'pid=,ppid=,rss=,%cpu='], { encoding: 'utf8', timeout: 3000 });
  for (const line of (r.stdout || '').split('\n')) {
    const m = line.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+([\d.]+)/);
    if (m) table.set(Number(m[1]), { ppid: Number(m[2]), rss: Number(m[3]) * 1024, cpu: Number(m[4]) });
  }
  return table;
}

// Proportional memory (PSS) counts shared pages once across processes; falls back to RSS.
function processMemory(pid, entry) {
  if (!HAS_PROC) return entry.rss || 0;
  try {
    const text = fs.readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8');
    const m = text.match(/^Pss:\s+(\d+)/m);
    if (m) return Number(m[1]) * 1024;
  } catch (_) { /* gone or not permitted */ }
  try {
    const m = fs.readFileSync(`/proc/${pid}/status`, 'utf8').match(/^VmRSS:\s+(\d+)/m);
    if (m) return Number(m[1]) * 1024;
  } catch (_) { /* gone */ }
  return 0;
}

function descendants(table, root) {
  const children = new Map();
  for (const [pid, p] of table) {
    if (!children.has(p.ppid)) children.set(p.ppid, []);
    children.get(p.ppid).push(pid);
  }
  const out = [];
  const stack = [root];
  while (stack.length) {
    const pid = stack.pop();
    if (!table.has(pid)) continue;
    out.push(pid);
    for (const c of children.get(pid) || []) stack.push(c);
  }
  return out;
}

// --- Sampling ------------------------------------------------------------------------------

// panes: Map<sessionId, { pid }>; sessions: [{ id, groupId }]
function sample(panes, sessions) {
  const now = Date.now();
  const machine = machineMemory();
  const table = procTable();
  const cores = os.cpus().length || 1;
  const hz = ticksPerSecond();
  const prev = u.last;
  const elapsed = prev ? (now - prev.at) / 1000 : 0;
  const bootTicks = HAS_PROC ? bootTimeTicks(hz) : 0;

  const bySession = {};
  for (const s of sessions) {
    const pane = panes.get(s.id);
    if (!pane) continue;
    let mem = 0;
    let cpuTicks = 0;
    let cpuPct = 0;
    for (const pid of descendants(table, pane.pid)) {
      const p = table.get(pid);
      mem += processMemory(pid, p);
      if (!HAS_PROC) { cpuPct += p.cpu || 0; continue; }
      if (!prev) continue;
      const before = prev.ticks.get(pid);
      if (before !== undefined) cpuTicks += Math.max(0, p.ticks - before);
      // Started since the last reading: all of its CPU time falls in this interval.
      else if (bootTicks && (p.start + bootTicks) / hz * 1000 >= prev.at) cpuTicks += p.ticks;
    }
    const cpu = HAS_PROC
      ? (prev && elapsed > 0 ? round1((cpuTicks / hz / elapsed / cores) * 100) : null)
      : round1(cpuPct / cores);
    bySession[s.id] = { mem, memPercent: pct(mem, machine.total), cpu };
  }

  const byGroup = {};
  for (const s of sessions) {
    const one = bySession[s.id];
    if (!one) continue;
    const g = byGroup[s.groupId] || (byGroup[s.groupId] = { mem: 0, memPercent: 0, cpu: null });
    g.mem += one.mem;
    if (one.cpu !== null) g.cpu = round1((g.cpu || 0) + one.cpu);
  }
  for (const g of Object.values(byGroup)) g.memPercent = pct(g.mem, machine.total);

  if (HAS_PROC) u.last = { at: now, ticks: new Map([...table].map(([pid, p]) => [pid, p.ticks])) };
  u.snapshot = { at: now, intervalMs: SAMPLE_MS, cores, machine, groups: byGroup, sessions: bySession };
  return u.snapshot;
}

const round1 = (n) => Math.round(n * 10) / 10;

let bootMs = 0;
// Boot time in clock ticks since the epoch, so a process start (ticks after boot) maps to wall time.
function bootTimeTicks(hz) {
  if (!bootMs) {
    try {
      const m = fs.readFileSync('/proc/stat', 'utf8').match(/^btime\s+(\d+)/m);
      bootMs = m ? Number(m[1]) * 1000 : 0;
    } catch (_) { bootMs = 0; }
  }
  return bootMs ? (bootMs / 1000) * hz : 0;
}

// Starts the sampler. `source()` returns { panes, sessions } from the session store.
function startUsage(source) {
  if (u.timer) return;
  const tick = () => {
    try {
      const { panes, sessions } = source();
      sample(panes, sessions);
    } catch (err) {
      process.stderr.write(`web-tmux: usage sample failed: ${err.message}\n`);
    }
  };
  tick();
  u.timer = setInterval(tick, SAMPLE_MS);
  u.timer.unref();
}

function usageSnapshot() {
  return u.snapshot;
}

module.exports = { startUsage, usageSnapshot, machineMemory, SAMPLE_MS };
