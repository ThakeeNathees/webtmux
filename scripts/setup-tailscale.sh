#!/usr/bin/env bash
# Install Tailscale, start it on boot, and ask before the settings that keep this laptop reachable.
set -euo pipefail
source "$(dirname "$0")/common.sh"
cd "$ROOT"

if [[ -t 1 ]]; then
  B=$'\033[1m' G=$'\033[32m' Y=$'\033[33m' R=$'\033[0m'
else
  B= G= Y= R=
fi

say() { printf '%swebtmux:%s %s\n' "$B" "$R" "$*"; }
ok() { printf '%swebtmux:%s %s%s%s\n' "$B" "$R" "$G" "$*" "$R"; }

# Returns 0 for y, 1 for n. A closed stdin counts as no.
ask() {
  local reply
  while true; do
    printf '%swebtmux:%s %s%s%s [y/n] ' "$B" "$R" "$Y" "$1" "$R"
    read -r reply || return 1
    case "${reply,,}" in
      y|yes) return 0 ;;
      n|no) return 1 ;;
    esac
    say "Answer y or n."
  done
}

svc() { systemctl "$1" "$2" 2>/dev/null || true; }

masked() {
  local target
  for target in sleep.target suspend.target hibernate.target hybrid-sleep.target; do
    [[ "$(svc is-enabled "$target")" == masked ]] || return 1
  done
}

# BackendState, IPv4, MagicDNS name. Empty output when the daemon is not answering.
tailscale_line() {
  local json
  json="$(tailscale status --json 2>/dev/null || true)"
  node -e '
    let s = "";
    process.stdin.on("data", (d) => { s += d; });
    process.stdin.on("end", () => {
      try {
        const j = JSON.parse(s);
        const self = j.Self || {};
        const ip = (self.TailscaleIPs || []).find((x) => x.includes(".")) || "";
        const dns = String(self.DNSName || "").replace(/\.$/, "");
        process.stdout.write(`${j.BackendState || "Unknown"}\t${ip}\t${dns}\n`);
      } catch {
        process.stdout.write("unavailable\t\t\n");
      }
    });
  ' <<<"$json"
}

say "Tailscale setup. Each step that is already done is skipped."

if command -v tailscale >/dev/null 2>&1; then
  ok "Tailscale is already installed."
else
  ask "Installing Tailscale. Continue?" || { say "Left Tailscale uninstalled."; exit 0; }
  command -v pacman >/dev/null 2>&1 || { say "Install the tailscale package with your package manager, then run this script again."; exit 1; }
  sudo pacman -S --needed --noconfirm tailscale
  ok "Tailscale is installed."
fi

enabled="$(svc is-enabled tailscaled)"
active="$(svc is-active tailscaled)"
running=0
if [[ "$enabled" == enabled && "$active" == active ]]; then
  ok "tailscaled is already enabled and running."
  running=1
elif [[ "$enabled" == enabled ]]; then
  ok "tailscaled is already enabled."
  if ask "tailscaled is not running. Start it now?"; then
    sudo systemctl start tailscaled
    running=1
  else
    say "Left tailscaled stopped."
  fi
else
  if ask "tailscaled is not enabled. Enable it and start it now, so it comes back on boot?"; then
    sudo systemctl enable --now tailscaled
    running=1
  else
    say "Left tailscaled disabled."
  fi
fi

if [[ "$running" == 1 ]]; then
  line="$(tailscale_line)"
  state="${line%%$'\t'*}"
  rest="${line#*$'\t'}"
  ip="${rest%%$'\t'*}"
  dns="${rest#*$'\t'}"
  if [[ "$state" == Running && -n "$ip" ]]; then
    ok "Already logged in at ${ip}${dns:+ ($dns)}."
  elif ask "This machine is not on your tailnet. Log in now? A link will be printed."; then
    sudo tailscale up
    line="$(tailscale_line)"
    rest="${line#*$'\t'}"
    ip="${rest%%$'\t'*}"
    dns="${rest#*$'\t'}"
    [[ -n "$ip" ]] && ok "Logged in at ${ip}${dns:+ ($dns)}."
  else
    say "Left this machine logged out."
  fi
else
  say "This machine is not on your tailnet yet. Start tailscaled and run this script again to log in."
fi

if masked; then
  ok "Suspend and hibernate are already disabled, so a locked screen stays reachable."
elif ask "Locking the screen needs nothing extra: Tailscale keeps running. Sleep is what drops the laptop off the network. Disable suspend and hibernate so it stays reachable while locked or with the lid closed? It will not sleep, and the battery drains if it is unplugged."; then
  sudo mkdir -p /etc/systemd/logind.conf.d
  sudo tee /etc/systemd/logind.conf.d/webtmux-stay-awake.conf >/dev/null <<'EOF'
[Login]
HandleLidSwitch=ignore
HandleLidSwitchExternalPower=ignore
HandleLidSwitchDocked=ignore
IdleAction=ignore
EOF
  sudo systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target
  ok "Suspend and hibernate are disabled. The laptop stays on while locked or with the lid closed."
else
  say "Sleep stays as it is. Locking the screen still leaves Tailscale running, but the laptop drops off if it suspends."
fi

host=""
if [[ -f "$UNIT_FILE" ]]; then
  host="$(sed -n 's/^Environment=WEB_TMUX_HOST=//p' "$UNIT_FILE" | head -n 1)"
fi
if [[ -n "$host" && "$host" != 127.0.0.1 ]]; then
  ok "webtmux is already open on the network (${host})."
elif ask "Open webtmux on the network so your phone can reach it through Tailscale? This reinstalls the service and asks for a password if you do not have one."; then
  if ! node -e "process.exit(require('./src/lib/auth').hasPassword() ? 0 : 1)"; then
    "$ROOT/scripts/set-password.sh"
  fi
  WEB_TMUX_HOST=0.0.0.0 "$ROOT/scripts/install.sh"
else
  say "webtmux stays on this machine only. Your phone cannot open it until it listens on the network."
fi

if [[ -n "${ip:-}" ]]; then
  port="$(sed -n 's/^Environment=PORT=//p' "$UNIT_FILE" 2>/dev/null | head -n 1)"
  say "On your phone, connect Tailscale with the same account and open http://${ip}:${port:-8787}"
fi
