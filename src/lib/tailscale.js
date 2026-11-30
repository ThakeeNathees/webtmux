'use strict';

// This machine's Tailscale status for the dashboard. Only names and addresses are kept.

const { spawnSync } = require('child_process');

const CACHE_MS = 5000;
let cached = { at: 0, value: null };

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

function defaultRun() {
  return spawnSync('tailscale', ['status', '--json'], { encoding: 'utf8', timeout: 1500 });
}

function tailscaleStatus(run) {
  const now = Date.now();
  if (!run && cached.value && now - cached.at < CACHE_MS) return cached.value;
  const r = (run || defaultRun)();
  let value;
  if (r.error && r.error.code === 'ENOENT') {
    value = { installed: false };
  } else {
    try {
      value = summarize(JSON.parse(r.stdout));
    } catch (_) {
      value = { installed: true, state: 'unavailable' };
    }
  }
  if (!run) cached = { at: now, value };
  return value;
}

module.exports = { tailscaleStatus, summarize };
