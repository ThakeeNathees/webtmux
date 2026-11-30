'use strict';

// Whether this machine is kept awake, and the dashboard switch for it. Awake means the sleep
// targets are masked.

const { execFile } = require('child_process');

const BIN = '/usr/local/bin/webtmux-awake'; // installed by setup-tailscale.sh
const TARGETS = ['sleep.target', 'suspend.target', 'hibernate.target', 'hybrid-sleep.target'];
const CACHE_MS = 5000;
let cached = { at: 0, value: null };
let pending = null;

const exec = (file, args, timeout) => new Promise((resolve) => {
  execFile(file, args, { encoding: 'utf8', timeout }, (error, stdout) => resolve({ error, stdout }));
});

function refresh() {
  if (!pending) {
    // is-enabled exits non-zero for masked units, so only its output counts.
    pending = exec('systemctl', ['is-enabled', ...TARGETS], 1500).then((r) => {
      const states = String(r.stdout || '').trim().split('\n').filter(Boolean);
      const value = states.length === TARGETS.length
        ? { supported: true, on: states.every((s) => s === 'masked') }
        : { supported: false };
      cached = { at: Date.now(), value };
      pending = null;
    });
  }
  return pending;
}

// Never waits: returns the last answer (null before the first) and refreshes in the background.
function awakeStatus() {
  if (Date.now() - cached.at >= CACHE_MS) refresh();
  return cached.value;
}

async function setAwake(on) {
  if (typeof on !== 'boolean') return { status: 400, body: { error: 'bad request' } };
  const r = await exec('sudo', ['-n', BIN, on ? 'on' : 'off'], 15000);
  await pending; // an older answer must not replace the new one
  await refresh();
  const error = r.error ? 'Could not change this. Run scripts/setup-tailscale.sh on this machine to allow it.' : undefined;
  return { status: 200, body: { ...cached.value, error } };
}

module.exports = { awakeStatus, setAwake };
