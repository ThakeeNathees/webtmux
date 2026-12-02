#!/usr/bin/env bash
# Shared by install.sh, uninstall.sh, update.sh and setup-tailscale.sh.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
UNIT_NAME=webtmux
UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
UNIT_FILE="$UNIT_DIR/$UNIT_NAME.service"

need() {
  command -v "$1" >/dev/null 2>&1 || { echo "webtmux: $1 is required" >&2; exit 1; }
}

# Node and tmux first, then the PATH of the shell that ran the script.
service_path() {
  need node
  need tmux
  # Resolve symlinks and drop fnm's per-shell dirs: they live in /run and vanish on reboot.
  local node_dir rest
  node_dir="$(dirname "$(readlink -f "$(command -v node)")")"
  rest="$(printf '%s' "$PATH" | tr ':' '\n' | grep -v '/fnm_multishells/' | paste -sd: -)"
  printf '%s:%s:%s' "$node_dir" "$(dirname "$(command -v tmux)")" "$rest"
}

render_unit() {
  local root=$1 node=$2 port=$3 path=$4 host=${5:-} allow=${6:-}
  [[ "$port" =~ ^[0-9]+$ ]] || { echo "webtmux: PORT must be a number" >&2; return 1; }
  [[ "$host" =~ ^[0-9.]*$ ]] || { echo "webtmux: WEB_TMUX_HOST must be an IPv4 address" >&2; return 1; }
  [[ "$allow" =~ ^[0-9./,]*$ ]] || { echo "webtmux: WEB_TMUX_ALLOW must be IPv4 ranges like 192.168.1.0/24" >&2; return 1; }
  cat <<EOF
[Unit]
Description=webtmux
After=network.target

[Service]
WorkingDirectory=$root
Environment=NODE_ENV=production
Environment=PORT=$port
Environment=WEB_TMUX_HOST=${host:-127.0.0.1}
Environment=WEB_TMUX_ALLOW=$allow
Environment=PATH=$path
ExecStart=$node server.js
KillMode=process
Restart=on-failure
RestartSec=3

[Install]
WantedBy=default.target
EOF
}

write_unit() {
  mkdir -p "$UNIT_DIR"
  render_unit "$ROOT" "$(readlink -f "$(command -v node)")" "$PORT" "$(service_path)" "${WEB_TMUX_HOST:-}" "${WEB_TMUX_ALLOW:-}" > "$UNIT_FILE"
}

port_in_use() {
  command -v ss >/dev/null 2>&1 || return 1
  ss -ltn "sport = :$PORT" | grep -q ":$PORT"
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  case "${1:-}" in
    render-unit) render_unit "${2:-}" "${3:-}" "${4:-}" "${5:-}" "${6:-}" "${7:-}" ;;
    *) echo "webtmux: source this file from the other scripts" >&2; exit 1 ;;
  esac
fi
