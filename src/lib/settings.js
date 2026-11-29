'use strict';

// Owner settings, kept in ~/.config/web-tmux/settings.json (or $XDG_CONFIG_HOME, or $WEB_TMUX_CONFIG_DIR).
// Every key has a default and a validator; unknown keys are rejected, so the file only holds known values.

const fs = require('fs');
const os = require('os');
const path = require('path');
const keyDefaults = require('./key-defaults');

const DEFAULTS = Object.freeze({
  theme: 'dark',
  startDir: null, // null: home directory
  shell: null, // null: $SHELL, else /bin/bash
  fontSize: 13,
  cursorStyle: 'block',
  cursorBlink: true,
  scrollback: 2000,
  memoryThreshold: 90, // percent of machine memory; the indicator turns red above it
  leader: keyDefaults.DEFAULT_LEADER,
  bindings: Object.freeze({}), // overrides of keyDefaults.DEFAULT_BINDINGS, { action: key }
  focusRepeat: true, // leader l l: focus moves repeat for a moment without the leader
  keyHints: true, // after the leader, a popup lists the keys (off: a small badge and a 1 s timeout)
  newTerminalPlacement: 'docked', // 'docked', 'floating', or 'tab'; splits stay in the grid
  floatingWidth: 640,
  floatingHeight: 400,
});

const THEMES = ['dark', 'light'];
const CURSORS = ['block', 'bar', 'underline'];
const PLACEMENTS = ['docked', 'floating', 'tab'];

function expandHome(p) {
  if (p === '~') return os.homedir();
  if (p.startsWith('~/')) return path.join(os.homedir(), p.slice(2));
  return p;
}

function isDir(p) {
  try { return fs.statSync(p).isDirectory(); } catch (_) { return false; }
}

function isExecutable(p) {
  try {
    if (!fs.statSync(p).isFile()) return false;
    fs.accessSync(p, fs.constants.X_OK);
    return true;
  } catch (_) {
    return false;
  }
}

const badPath = (v) => typeof v !== 'string' || !v || v.length > 4096 || /[\u0000-\u001f]/.test(v);
const isAbs = (v) => path.isAbsolute(v) || v === '~' || v.startsWith('~/');

// Each validator returns { value } or { error }.
const VALIDATE = {
  theme: (v) => (THEMES.includes(v) ? { value: v } : { error: `theme must be one of ${THEMES.join(', ')}` }),
  startDir: (v) => {
    if (v === null || v === '') return { value: null };
    if (badPath(v) || !isAbs(v)) return { error: 'start directory must be an absolute path' };
    if (!isDir(expandHome(v))) return { error: 'start directory not found' };
    return { value: v };
  },
  shell: (v) => {
    if (v === null || v === '') return { value: null };
    if (badPath(v) || !path.isAbsolute(v)) return { error: 'shell must be an absolute path' };
    if (!isExecutable(v)) return { error: 'shell not found or not executable' };
    return { value: v };
  },
  fontSize: (v) => (Number.isInteger(v) && v >= 8 && v <= 32 ? { value: v } : { error: 'font size must be 8 to 32' }),
  cursorStyle: (v) => (CURSORS.includes(v) ? { value: v } : { error: `cursor style must be one of ${CURSORS.join(', ')}` }),
  cursorBlink: (v) => (typeof v === 'boolean' ? { value: v } : { error: 'cursor blink must be true or false' }),
  scrollback: (v) => (Number.isInteger(v) && v >= 100 && v <= 100000
    ? { value: v } : { error: 'scrollback must be 100 to 100000 lines' }),
  memoryThreshold: (v) => (Number.isInteger(v) && v >= 50 && v <= 99
    ? { value: v } : { error: 'memory alert must be 50 to 99 percent' }),
  leader: (v) => (keyDefaults.parseLeader(v)
    ? { value: v } : { error: 'leader must be a key with Ctrl, Alt or Meta, like Ctrl+Semicolon' }),
  bindings: (v) => keyDefaults.checkBindings(v),
  focusRepeat: (v) => (typeof v === 'boolean' ? { value: v } : { error: 'focus repeat must be true or false' }),
  keyHints: (v) => (typeof v === 'boolean' ? { value: v } : { error: 'key hints must be true or false' }),
  newTerminalPlacement: (v) => (PLACEMENTS.includes(v)
    ? { value: v } : { error: 'new terminal must be docked, floating, or tab' }),
  floatingWidth: (v) => (Number.isInteger(v) && v >= 320 && v <= 1600
    ? { value: v } : { error: 'floating width must be 320 to 1600' }),
  floatingHeight: (v) => (Number.isInteger(v) && v >= 200 && v <= 1200
    ? { value: v } : { error: 'floating height must be 200 to 1200' }),
};

const st = globalThis.__webTmuxSettings || (globalThis.__webTmuxSettings = { file: '', values: { ...DEFAULTS } });

function configPath(env = process.env) {
  const dir = env.WEB_TMUX_CONFIG_DIR
    || path.join(env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'web-tmux');
  return path.join(dir, 'settings.json');
}

// Loads the file. Values that fail validation fall back to their defaults; an unreadable file is
// moved aside so the next save doesn't silently replace something the owner wrote by hand.
function loadSettings(file = configPath()) {
  st.file = file;
  st.values = { ...DEFAULTS };
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return st.values;
    const aside = `${file}.bad-${Date.now()}`;
    try { fs.renameSync(file, aside); } catch (_) { /* leave it */ }
    process.stderr.write(`webtmux: settings file unreadable, moved to ${aside}\n`);
    return st.values;
  }
  if (raw && typeof raw === 'object') {
    for (const key of Object.keys(DEFAULTS)) {
      if (raw[key] === undefined) continue;
      const r = VALIDATE[key](raw[key]);
      if (!r.error) st.values[key] = r.value;
    }
  }
  return st.values;
}

function writeSettings() {
  fs.mkdirSync(path.dirname(st.file), { recursive: true, mode: 0o700 });
  // Only values that differ from the defaults are written, so new defaults reach old installs.
  const out = {};
  for (const [k, v] of Object.entries(st.values)) if (JSON.stringify(v) !== JSON.stringify(DEFAULTS[k])) out[k] = v;
  const tmp = `${st.file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(out, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, st.file);
}

function getSettings() {
  return { ...st.values };
}

// Applies a partial update. All keys are checked first; nothing changes if any is invalid.
// `null` for a key resets it to its default.
function updateSettings(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return { status: 400, body: { error: 'bad request' } };
  const next = {};
  for (const [key, value] of Object.entries(patch)) {
    if (!Object.prototype.hasOwnProperty.call(DEFAULTS, key)) return { status: 400, body: { error: `unknown setting ${key}`, key } };
    const r = value === null ? { value: DEFAULTS[key] } : VALIDATE[key](value);
    if (r.error) return { status: 400, body: { error: r.error, key } };
    next[key] = r.value;
  }
  Object.assign(st.values, next);
  writeSettings();
  return { status: 200, body: { settings: getSettings(), defaults: DEFAULTS } };
}

module.exports = { DEFAULTS, configPath, loadSettings, getSettings, updateSettings, expandHome, isDir };

// The theme for the first paint, read straight from the file by the page layout (no side effects).
function readTheme(file = configPath()) {
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    return THEMES.includes(raw && raw.theme) ? raw.theme : DEFAULTS.theme;
  } catch (_) {
    return DEFAULTS.theme;
  }
}

module.exports.readTheme = readTheme;
