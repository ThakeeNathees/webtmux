'use strict';

// This machine's Tailscale status for the dashboard. Only names and addresses are kept.

const { execFile } = require('child_process');

const CACHE_MS = 5000;
const STATUS_MS = 1500;
const CHANGE_MS = 15000;
let cached = { at: 0, value: null };
let pending = null;

function device(node) {
  const ips = Array.isArray(node.TailscaleIPs) ? node.TailscaleIPs : [];
  return {
    hostname: node.HostName || '',
    dns: String(node.DNSName || '').replace(/\.$/, ''),
    ip: ips.find((ip) => ip.includes('.')) || '',
    online: Boolean(node.Online),
    os: node.OS || '',
  };
}

function summarize(raw) {
  const self = device((raw && raw.Self) || {});
  const peers = Object.values((raw && raw.Peer) || {})
    .filter((peer) => peer && typeof peer === 'object')
    .map(device)
    .sort((a, b) => Number(b.online) - Number(a.online) || a.hostname.localeCompare(b.hostname));
  return {
    installed: true,
    state: raw.BackendState || 'Unknown',
    hostname: self.hostname,
    dns: self.dns,
    ip: self.ip,
    online: self.online,
    peers,
  };
}

function parse(r) {
  if (r.error && r.error.code === 'ENOENT') return { installed: false };
  try {
    return summarize(JSON.parse(r.stdout));
  } catch (_) {
    return { installed: true, state: 'unavailable' };
  }
}

const exec = (file, args, timeout) => new Promise((resolve) => {
  execFile(file, args, { encoding: 'utf8', timeout }, (error, stdout, stderr) => resolve({ error, stdout, stderr }));
});

function refresh() {
  if (!pending) {
    pending = exec('tailscale', ['status', '--json'], STATUS_MS).then((r) => {
      cached = { at: Date.now(), value: parse(r) };
      pending = null;
    });
  }
  return pending;
}

// Never waits for the command, which would stall every terminal: it returns the last answer (null
// before the first one) and fetches a new one in the background. Tests pass their own run.
function tailscaleStatus(run) {
  if (run) return parse(run());
  if (Date.now() - cached.at >= CACHE_MS) refresh();
  return cached.value;
}

// Connects or disconnects this machine. Resolves to '' on success, or a message for the dashboard.
// Without permission of its own it uses the sudo rule from setup-tailscale.sh, which allows
// exactly these two commands.
async function setConnected(on) {
  const verb = on ? 'up' : 'down';
  let r = await exec('tailscale', [verb], CHANGE_MS);
  let message = '';
  if (r.error && r.error.code !== 'ENOENT') { // not installed: nothing to connect
    if (/access denied/i.test(r.stderr)) {
      r = await exec('sudo', ['-n', '/usr/bin/tailscale', verb], CHANGE_MS);
      if (r.error) message = 'Tailscale needs permission. Run scripts/setup-tailscale.sh on this machine.';
    } else {
      message = `"tailscale ${verb}" failed. Run it in a terminal to see why.`;
    }
  }
  await pending; // an older answer must not replace the new one
  await refresh();
  return message;
}

module.exports = { tailscaleStatus, summarize, setConnected };
