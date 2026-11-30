#!/usr/bin/env bash
# Pull, rebuild, and restart the service installed by install.sh.
set -euo pipefail
source "$(dirname "$0")/common.sh"
cd "$ROOT"

need node
need pnpm
need systemctl
if [[ ! -f "$UNIT_FILE" ]]; then
  echo "webtmux: no service yet. Run scripts/install.sh" >&2
  exit 1
fi

if [[ -z "${PORT+x}" ]]; then
  existing="$(sed -n 's/^Environment=PORT=//p' "$UNIT_FILE" | head -n 1)"
  PORT="${existing:-8787}"
fi

if [[ -z "${WEB_TMUX_HOST+x}" ]]; then
  WEB_TMUX_HOST="$(sed -n 's/^Environment=WEB_TMUX_HOST=//p' "$UNIT_FILE" | head -n 1)"
fi

if [[ -z "${WEB_TMUX_ALLOW+x}" ]]; then
  WEB_TMUX_ALLOW="$(sed -n 's/^Environment=WEB_TMUX_ALLOW=//p' "$UNIT_FILE" | head -n 1)"
fi

if [[ -d "$ROOT/.git" ]]; then
  git -C "$ROOT" pull --ff-only
fi
pnpm install
# Next rejects a preset NODE_ENV (this shell often has development) and sets production itself.
env -u NODE_ENV pnpm build
write_unit
systemctl --user daemon-reload
systemctl --user restart "$UNIT_NAME.service"
echo "webtmux updated. Reload the browser tab."
