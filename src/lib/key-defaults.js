'use strict';

// Leader key and bindings shared by the browser (src/lib/keys.js) and the server's settings check.
// A binding is one key pressed after the leader, matched on `event.key` ("l", "L", ":", "1").

const DEFAULT_LEADER = 'Ctrl+Semicolon';

const ACTIONS = [
  ['focusLeft', 'h', 'Focus window to the left'],
  ['focusDown', 'j', 'Focus window below'],
  ['focusUp', 'k', 'Focus window above'],
  ['focusRight', 'l', 'Focus window to the right'],
  ['moveLeft', 'H', 'Move window left'],
  ['moveDown', 'J', 'Move window down'],
  ['moveUp', 'K', 'Move window up'],
  ['moveRight', 'L', 'Move window right'],
  ['group1', '1', 'Jump to group 1'],
  ['group2', '2', 'Jump to group 2'],
  ['group3', '3', 'Jump to group 3'],
  ['group4', '4', 'Jump to group 4'],
  ['group5', '5', 'Jump to group 5'],
  ['group6', '6', 'Jump to group 6'],
  ['group7', '7', 'Jump to group 7'],
  ['group8', '8', 'Jump to group 8'],
  ['group9', '9', 'Jump to group 9'],
  ['newTerminal', 'c', 'New terminal'],
  ['splitRight', 'v', 'New terminal to the right'],
  ['splitBelow', 's', 'New terminal below'],
  ['close', 'q', 'Close window'],
  ['palette', ':', 'Command palette'],
];

const DEFAULT_BINDINGS = Object.freeze(Object.fromEntries(ACTIONS.map(([action, key]) => [action, key])));
const ACTION_LABELS = Object.freeze(Object.fromEntries(ACTIONS.map(([action, , label]) => [action, label])));
const FOCUS_ACTIONS = ['focusLeft', 'focusDown', 'focusUp', 'focusRight'];

const MODIFIERS = ['Ctrl', 'Alt', 'Shift', 'Meta'];

// "Ctrl+Semicolon" → { ctrl: true, alt: false, shift: false, meta: false, code: 'Semicolon' }.
// The last part is a KeyboardEvent.code (physical key), so the leader works on any layout.
function parseLeader(text) {
  if (typeof text !== 'string' || text.length > 40) return null;
  const parts = text.split('+');
  const code = parts.pop();
  if (!/^(Key[A-Z]|Digit[0-9]|Semicolon|Quote|Comma|Period|Slash|Backslash|BracketLeft|BracketRight|Backquote|Minus|Equal|Space|F([1-9]|1[0-2]))$/.test(code)) return null;
  const mods = new Set(parts);
  if (mods.size !== parts.length || ![...mods].every((m) => MODIFIERS.includes(m))) return null;
  // A leader without Ctrl, Alt or Meta would steal ordinary typing.
  if (!mods.has('Ctrl') && !mods.has('Alt') && !mods.has('Meta')) return null;
  return { ctrl: mods.has('Ctrl'), alt: mods.has('Alt'), shift: mods.has('Shift'), meta: mods.has('Meta'), code };
}

// Checks a bindings override against the defaults: known actions, single printable keys, no key
// used twice once merged. Returns { value } or { error }.
function checkBindings(value) {
  if (value === null) return { value: {} };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'bindings must be an object' };
  const out = {};
  for (const [action, key] of Object.entries(value)) {
    if (action === 'maximize') continue; // removed; keep the rest of an old bindings file
    if (!Object.prototype.hasOwnProperty.call(DEFAULT_BINDINGS, action)) return { error: `unknown action ${action}` };
    if (typeof key !== 'string' || [...key].length !== 1 || /[\s\u0000-\u001f]/.test(key)) {
      return { error: `${ACTION_LABELS[action]}: use a single key` };
    }
    if (key !== DEFAULT_BINDINGS[action]) out[action] = key;
  }
  const merged = { ...DEFAULT_BINDINGS, ...out };
  const seen = new Map();
  for (const [action, key] of Object.entries(merged)) {
    if (seen.has(key)) return { error: `"${key}" is used by both ${ACTION_LABELS[seen.get(key)]} and ${ACTION_LABELS[action]}` };
    seen.set(key, action);
  }
  return { value: out };
}

module.exports = {
  DEFAULT_LEADER, DEFAULT_BINDINGS, ACTION_LABELS, FOCUS_ACTIONS, ACTIONS, parseLeader, checkBindings,
};

const CODE_LABELS = {
  Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\', BracketLeft: '[',
  BracketRight: ']', Backquote: '`', Minus: '-', Equal: '=', Space: 'Space',
};

// "Ctrl+Semicolon" → "Ctrl+;" for display.
function leaderLabel(text) {
  const parts = String(text || DEFAULT_LEADER).split('+');
  const code = parts.pop();
  const key = CODE_LABELS[code] || code.replace(/^Key/, '').replace(/^Digit/, '');
  return [...parts, key].join('+');
}

// A recorded KeyboardEvent → "Ctrl+Shift+KeyB", or null if it can't be a leader.
function leaderFromEvent(e) {
  const mods = [];
  if (e.ctrlKey) mods.push('Ctrl');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  if (e.metaKey) mods.push('Meta');
  const text = [...mods, e.code].join('+');
  return parseLeader(text) ? text : null;
}

module.exports.leaderLabel = leaderLabel;
module.exports.leaderFromEvent = leaderFromEvent;
