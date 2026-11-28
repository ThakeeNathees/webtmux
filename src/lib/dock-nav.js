'use client';

// Moving focus and windows between Dockview groups by direction, from their on-screen positions.

const POSITION = { left: 'left', right: 'right', up: 'top', down: 'bottom' };

function center(r) {
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

// The nearest visible group in a direction from the active one, or null.
export function neighbor(api, dir) {
  const active = api.activeGroup;
  if (!active) return null;
  const r0 = active.element.getBoundingClientRect();
  const c0 = center(r0);
  let best = null;
  let bestScore = Infinity;
  for (const g of api.groups) {
    if (g === active) continue;
    const r = g.element.getBoundingClientRect();
    if (!r.width || !r.height) continue; // hidden, e.g. behind a maximized window
    const c = center(r);
    const dx = c.x - c0.x;
    const dy = c.y - c0.y;
    const along = { left: -dx, right: dx, up: -dy, down: dy }[dir];
    const across = dir === 'left' || dir === 'right' ? Math.abs(dy) : Math.abs(dx);
    if (along <= 1) continue;
    const score = along + across * 2;
    if (score < bestScore) { bestScore = score; best = g; }
  }
  return best;
}

export function focusDirection(api, dir) {
  const g = neighbor(api, dir);
  const panel = g && g.activePanel;
  if (panel) panel.api.setActive();
  return !!panel;
}

// Moves the active window next to its neighbor in that direction, or to that edge of the layout.
export function moveDirection(api, dir) {
  const panel = api.activePanel;
  if (!panel) return false;
  const g = neighbor(api, dir);
  if (g) panel.api.moveTo({ group: g, position: POSITION[dir] });
  else if (panel.group.panels.length > 1 || api.groups.length > 1) panel.api.moveTo({ position: POSITION[dir] });
  else return false;
  panel.api.setActive();
  return true;
}

export function toggleMaximize(api) {
  const g = api.activeGroup;
  if (!g || g.api.location.type !== 'grid') return;
  if (g.api.isMaximized()) g.api.exitMaximized();
  else g.api.maximize();
}
