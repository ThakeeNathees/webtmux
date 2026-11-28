'use client';

// Reads the active theme's --term-* tokens into an xterm.js theme.
// Tokens may use any CSS color syntax (oklch, …); xterm needs hex/rgba, so each one is resolved by painting it.

const KEYS = {
  background: 'background', foreground: 'foreground', cursor: 'cursor', selectionBackground: 'selection',
  black: 'black', red: 'red', green: 'green', yellow: 'yellow',
  blue: 'blue', magenta: 'magenta', cyan: 'cyan', white: 'white',
  brightBlack: 'bright-black', brightRed: 'bright-red', brightGreen: 'bright-green', brightYellow: 'bright-yellow',
  brightBlue: 'bright-blue', brightMagenta: 'bright-magenta', brightCyan: 'bright-cyan', brightWhite: 'bright-white',
};

let ctx;
function toRgba(color) {
  ctx ||= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  ctx.clearRect(0, 0, 1, 1);
  ctx.fillStyle = '#000';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
  if (a === 255) return `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
  return `rgba(${r}, ${g}, ${b}, ${(a / 255).toFixed(3)})`;
}

export function terminalTheme(el = document.documentElement) {
  const style = getComputedStyle(el);
  const theme = {};
  for (const [key, token] of Object.entries(KEYS)) {
    const value = style.getPropertyValue(`--term-${token}`).trim();
    if (value) theme[key] = toRgba(value);
  }
  theme.cursorAccent = theme.background;
  return theme;
}

export const TERMINAL_FONT = '"JetBrains Mono", ui-monospace, monospace';

// WebGL draws its glyph atlas from the font active at open, so wait for both weights first.
const fontsReady = new Map();
export function loadTerminalFont(size) {
  if (!fontsReady.has(size)) fontsReady.set(size, Promise.all([
    document.fonts.load(`400 ${size}px "JetBrains Mono"`),
    document.fonts.load(`700 ${size}px "JetBrains Mono"`),
  ]).then((sets) => {
    if (sets.some((faces) => !faces.length)) console.warn('web-tmux: JetBrains Mono did not load; using fallback font');
  }).catch(() => {}));
  return fontsReady.get(size);
}
