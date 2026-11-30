#!/usr/bin/env bash
# Install Tailscale, start it on boot, and ask before the settings that keep this laptop reachable.
# Usage: scripts/setup-tailscale.sh          set up
#        scripts/setup-tailscale.sh --undo   take back the system settings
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

# A value from the installed service, or nothing when there is no service yet.
unit_value() {
  [[ -f "$UNIT_FILE" ]] || return 0
  sed -n "s/^Environment=$1=//p" "$UNIT_FILE" | head -n 1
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

# The overrides exist so tests can point these at temporary folders.
LOGIND_FILE="${WEB_TMUX_LOGIND_DIR:-/etc/systemd/logind.conf.d}/webtmux-stay-awake.conf"
SUDOERS_FILE=/etc/sudoers.d/webtmux-tailscale
SUDO_COMMANDS="/usr/bin/tailscale up, /usr/bin/tailscale down"
AWAKE_BIN=/usr/local/bin/webtmux-awake
AWAKE_SUDOERS=/etc/sudoers.d/webtmux-awake
AWAKE_COMMANDS="$AWAKE_BIN on, $AWAKE_BIN off"
user="$(id -un 2>/dev/null || true)"

# Whether sudo already allows these commands without a password.
allowed() {
  # sudo wraps long lines to the terminal's width, so join them first.
  sudo -n -k -l 2>/dev/null | tr -s '[:space:]' ' ' | grep -qF "NOPASSWD: $1"
}

# Adds a sudo rule, checked first so a mistake cannot break sudo.
add_rule() {
  local rule
  rule="$(mktemp)"
  printf '%s ALL=(root) NOPASSWD: %s\n' "$user" "$2" > "$rule"
  sudo visudo -cf "$rule" >/dev/null
  sudo install -m 0440 -o root -g root "$rule" "$1"
  rm -f "$rule"
}

is_operator() {
  tailscale debug prefs 2>/dev/null | grep -qE "\"OperatorUser\": *\"${user}\""
}

undo() {
  if [[ -f "$LOGIND_FILE" ]] && ask "Let this laptop sleep and hibernate again?"; then
    sudo "$ROOT/scripts/webtmux-awake.sh" off
    ok "Sleep is back to how the system had it."
  fi
  if allowed "$AWAKE_COMMANDS" && ask "Remove the dashboard's permission to control sleep?"; then
    sudo rm -f "$AWAKE_SUDOERS" "$AWAKE_BIN"
  fi
  if allowed "$SUDO_COMMANDS" && ask "Remove the sudo rule the dashboard switch uses?"; then
    sudo rm -f "$SUDOERS_FILE"
  fi
  if is_operator && ask "Stop ${user} from changing Tailscale settings without sudo?"; then
    sudo tailscale set --operator=
  fi
  if [[ "$(svc is-enabled tailscaled)" == enabled ]] && ask "Disconnect and disable Tailscale on this machine?"; then
    sudo systemctl disable --now tailscaled
  fi
  say "Done. scripts/uninstall.sh removes the webtmux service."
}

case "${1:-}" in
  "") ;;
  --undo) undo; exit 0 ;;
  *) say "Usage: scripts/setup-tailscale.sh [--undo]"; exit 1 ;;
esac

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

# Without a rule, only root may connect or disconnect, and the dashboard switch cannot do it.
if [[ "$running" == 1 ]]; then
  switch=0
  if allowed "$SUDO_COMMANDS"; then
    ok "The dashboard switch can already turn Tailscale off and on."
    switch=1
  elif [[ ! -x /usr/bin/tailscale ]]; then
    say "Tailscale is not at /usr/bin/tailscale, so no sudo rule was added."
  elif ask "Let the dashboard switch turn Tailscale off and on? This adds a sudo rule so ${user} can run only 'tailscale up' and 'tailscale down' without a password."; then
    add_rule "$SUDOERS_FILE" "$SUDO_COMMANDS"
    ok "The dashboard switch can turn Tailscale off and on."
    switch=1
  else
    say "The dashboard switch can block webtmux, but may not be able to disconnect Tailscale."
  fi
  if [[ "$switch" == 1 ]] && is_operator \
    && ask "${user} can also change every Tailscale setting without sudo. The switch no longer needs that. Remove it?"; then
    sudo tailscale set --operator=
    ok "Changing other Tailscale settings needs sudo again."
  fi
fi

if [[ -f "$LOGIND_FILE" ]] && grep -q '^HandleLidSwitch.*=ignore' <(grep -v Docked "$LOGIND_FILE"); then
  if ask "Closing the lid does not lock this laptop. Change that, so it locks and stays awake?"; then
    sudo "$ROOT/scripts/webtmux-awake.sh" on
    ok "Closing the lid now locks the screen."
  else
    say "Closing the lid still leaves the screen unlocked."
  fi
fi

if masked; then
  ok "Suspend and hibernate are already disabled, so a locked screen stays reachable."
elif ask "Sleep is what drops the laptop off the network. Disable suspend and hibernate, and lock the screen when the lid closes? It will not sleep, and the battery drains if it is unplugged."; then
  sudo "$ROOT/scripts/webtmux-awake.sh" on
  ok "Suspend and hibernate are disabled. Closing the lid locks the screen and the laptop stays on."
else
  say "Sleep stays as it is. Locking the screen still leaves Tailscale running, but the laptop drops off if it suspends."
fi

if allowed "$AWAKE_COMMANDS"; then
  ok "The dashboard can already switch keeping awake on and off."
elif ask "Add the Keep awake switch to the dashboard? This lets ${user}, and so anyone logged in to webtmux, turn sleep off and on without a password."; then
  sudo install -m 0755 -o root -g root "$ROOT/scripts/webtmux-awake.sh" "$AWAKE_BIN"
  add_rule "$AWAKE_SUDOERS" "$AWAKE_COMMANDS"
  ok "The Keep awake switch is ready."
else
  say "The Keep awake switch on the dashboard will not work."
fi

host="$(unit_value WEB_TMUX_HOST)"
if [[ -n "$host" && "$host" != 127.0.0.1 ]]; then
  ok "webtmux already accepts connections from other devices (${host})."
  allow="$(unit_value WEB_TMUX_ALLOW)"
  if [[ -n "$allow" ]]; then
    say "It is open to these networks: ${allow}. To limit it to Tailscale, run: WEB_TMUX_HOST=${host} scripts/install.sh"
  fi
  if ! node -e "process.exit(require('./src/lib/remote').info().allowed ? 0 : 1)"; then
    say "The dashboard switch is off, so other devices are blocked until you turn it on there."
  fi
elif ask "Let your phone reach webtmux through Tailscale? Only devices on your tailnet can connect. This reinstalls the service and asks for a password if you do not have one."; then
  if ! node -e "process.exit(require('./src/lib/auth').hasPassword() ? 0 : 1)"; then
    "$ROOT/scripts/set-password.sh"
  fi
  port="$(unit_value PORT)"
  PORT="${port:-${PORT:-8787}}" WEB_TMUX_HOST=0.0.0.0 WEB_TMUX_ALLOW= "$ROOT/scripts/install.sh"
else
  say "webtmux stays on this machine only. Your phone cannot open it until you allow that."
fi

if [[ -n "${ip:-}" ]] && ! node -e "process.exit(require('./src/lib/remote').info().allowed ? 0 : 1)"; then
  say "The dashboard switch is off. Turn it on there before connecting your phone."
elif [[ -n "${ip:-}" ]]; then
  port="$(unit_value PORT)"
  say "On your phone, connect Tailscale with the same account and open http://${ip}:${port:-8787}"
fi
