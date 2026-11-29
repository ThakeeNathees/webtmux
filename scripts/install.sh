#!/usr/bin/env bash
# Build webtmux and run it as a user service that starts on boot.
set -euo pipefail
source "$(dirname "$0")/common.sh"
cd "$ROOT"

need node
need pnpm
need tmux
need systemctl
PORT="${PORT:-8787}"
major="$(node -p 'Number(process.versions.node.split(".")[0])')"
(( major >= 22 )) || { echo "webtmux: need Node.js 22 or newer" >&2; exit 1; }

if ! systemctl --user is-active --quiet "$UNIT_NAME.service" && port_in_use; then
  echo "webtmux: port $PORT is already in use. Stop that process first." >&2
  exit 1
fi

if [[ -n "${WEB_TMUX_HOST:-}" && "$WEB_TMUX_HOST" != 127.0.0.1 ]] \
  && ! node -e "process.exit(require('./src/lib/auth').hasPassword() ? 0 : 1)"; then
  echo "webtmux: set a password first: node scripts/set-password.js" >&2
  exit 1
fi

pnpm install
# Next rejects a preset NODE_ENV and sets production itself.
env -u NODE_ENV pnpm build
write_unit
systemctl --user daemon-reload
systemctl --user enable "$UNIT_NAME.service"
systemctl --user restart "$UNIT_NAME.service"
if [[ "$(loginctl show-user "$USER" -p Linger --value 2>/dev/null || true)" != "yes" ]]; then
  loginctl enable-linger "$USER"
fi
echo "webtmux http://127.0.0.1:$PORT"
