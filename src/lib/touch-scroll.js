// A swipe scrolls the terminal. webtmux turns tmux's mouse mode on, so the swipe is sent as mouse
// wheel steps for tmux (or the program in it) to handle; without mouse mode, xterm scrolls itself.
export function swipeToScroll(element, term, send) {
  let last = null;
  let rest = 0;
  const start = (e) => {
    last = e.touches.length === 1 ? e.touches[0].clientY : null;
    rest = 0;
  };
  const move = (e) => {
    if (last === null || e.touches.length !== 1) return;
    e.preventDefault();
    e.stopPropagation(); // xterm's own touch scrolling would move twice
    const y = e.touches[0].clientY;
    rest += y - last;
    last = y;
    const row = element.clientHeight / term.rows || 16;
    const wheel = term.modes.mouseTrackingMode !== 'none';
    // One wheel step scrolls several lines in tmux, so it takes a longer swipe.
    const step = wheel ? row * 3 : row;
    const col = Math.ceil(term.cols / 2);
    const line = Math.ceil(term.rows / 2);
    while (Math.abs(rest) >= step) {
      const up = rest > 0; // the text follows the finger: dragging down shows earlier output
      rest -= up ? step : -step;
      if (wheel) send(`\x1b[<${up ? 64 : 65};${col};${line}M`);
      else term.scrollLines(up ? -1 : 1);
    }
  };
  const options = { capture: true, passive: false };
  element.addEventListener('touchstart', start, options);
  element.addEventListener('touchmove', move, options);
  return {
    dispose: () => {
      element.removeEventListener('touchstart', start, options);
      element.removeEventListener('touchmove', move, options);
    },
  };
}
