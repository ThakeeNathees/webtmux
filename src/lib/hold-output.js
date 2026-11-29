'use strict';

// Bytes held while a terminal is off-screen. Past the cap the stream is discarded: a terminal
// cannot skip the middle, so the caller reattaches. shortcut: 256KB, then one reattach.
const HOLD_CAP = 256 * 1024;

function createHold() {
  return { chunks: [], bytes: 0, overflow: false };
}

function pushHold(hold, bytes) {
  if (hold.overflow) return;
  if (hold.bytes + bytes.length > HOLD_CAP) {
    hold.chunks = [];
    hold.bytes = 0;
    hold.overflow = true;
    return;
  }
  hold.chunks.push(bytes);
  hold.bytes += bytes.length;
}

function drainHold(hold) {
  const overflow = hold.overflow;
  const chunks = hold.chunks;
  hold.chunks = [];
  hold.bytes = 0;
  hold.overflow = false;
  if (overflow || !chunks.length) return { overflow, data: null };
  let len = 0;
  for (const c of chunks) len += c.length;
  const data = new Uint8Array(len);
  let o = 0;
  for (const c of chunks) { data.set(c, o); o += c.length; }
  return { overflow: false, data };
}

module.exports = { HOLD_CAP, createHold, pushHold, drainHold };
