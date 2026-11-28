// The leader key state machine. Pure logic: no DOM, so it is unit-tested under node (test/check.js).
//
// Every key goes to the terminal except the leader. After the leader the app takes exactly one key,
// runs its action and goes back to normal. Esc, an unknown key, or the timeout cancels, and nothing
// is typed. Pressing the leader twice passes it on. Focus moves can repeat (`leader l l`) within a
// short window, unless turned off.

import keyDefaults from './key-defaults.js';

const { DEFAULT_BINDINGS, DEFAULT_LEADER, FOCUS_ACTIONS, parseLeader } = keyDefaults;

export const LEADER_TIMEOUT_MS = 1000;
export const REPEAT_MS = 600;

const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'OS']);

export function matchesLeader(e, leader) {
  return e.code === leader.code && !!e.ctrlKey === leader.ctrl && !!e.altKey === leader.alt
    && !!e.shiftKey === leader.shift && !!e.metaKey === leader.meta;
}

// The key pressed after the leader. With Ctrl still held, `event.key` is still the letter ("l"), so
// `leader Ctrl+l` counts as `leader l`.
function keyAfterLeader(e) {
  return typeof e.key === 'string' && [...e.key].length === 1 ? e.key : null;
}

// config(): { leader: 'Ctrl+Semicolon', bindings: {action: key}, repeat: true }
// onAction(action), onState('idle' | 'leader' | 'repeat')
// Returns, for each keydown: 'consume' (the caller stops the event) or 'pass'.
export function createLeader({ config, onAction, onState = () => {}, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let state = 'idle';
  let timer = null;

  const set = (next, ms) => {
    if (timer) { clearTimer(timer); timer = null; }
    if (state !== next) { state = next; onState(next); }
    if (ms) timer = setTimer(() => { timer = null; state = 'idle'; onState('idle'); }, ms);
  };

  const resolve = () => {
    const c = config() || {};
    const leader = parseLeader(c.leader || DEFAULT_LEADER) || parseLeader(DEFAULT_LEADER);
    const bindings = { ...DEFAULT_BINDINGS, ...(c.bindings || {}) };
    const byKey = new Map(Object.entries(bindings).map(([action, key]) => [key, action]));
    // With the key hint popup open, waiting for the key has no time limit.
    return { leader, byKey, repeat: c.repeat !== false, timeout: c.timeout === false ? 0 : LEADER_TIMEOUT_MS };
  };

  function handle(e) {
    if (e.isComposing) return 'pass';
    const { leader, byKey, repeat, timeout } = resolve();

    if (state === 'idle') {
      if (!matchesLeader(e, leader)) return 'pass';
      set('leader', timeout);
      return 'consume';
    }

    if (MODIFIER_KEYS.has(e.key)) return state === 'leader' ? 'consume' : 'pass';

    if (state === 'repeat') {
      const action = byKey.get(keyAfterLeader(e));
      if (FOCUS_ACTIONS.includes(action) && !e.altKey && !e.metaKey) {
        onAction(action);
        set('repeat', REPEAT_MS);
        return 'consume';
      }
      set('idle');
      return handle(e); // anything else is ordinary typing (or a new leader)
    }

    // state === 'leader'
    if (matchesLeader(e, leader)) { set('idle'); return 'pass'; } // leader twice: send it on
    if (e.key === 'Escape') { set('idle'); return 'consume'; }
    const action = e.altKey || e.metaKey ? undefined : byKey.get(keyAfterLeader(e));
    if (!action) { set('idle'); return 'consume'; } // unknown key: cancel, type nothing
    if (repeat && FOCUS_ACTIONS.includes(action)) set('repeat', REPEAT_MS);
    else set('idle');
    onAction(action);
    return 'consume';
  }

  return {
    handle,
    state: () => state,
    cancel: () => set('idle'),
  };
}
