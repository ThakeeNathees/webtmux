#!/bin/bash
# Keeps this laptop awake, or lets it sleep again. Runs as root.
# setup-tailscale.sh installs a root-owned copy for the dashboard switch, so editing this file in
# the checkout does not change what runs without a password.
# Usage: webtmux-awake on|off
set -euo pipefail
PATH=/usr/bin:/bin

dir=/etc/systemd/logind.conf.d
# Tests point this elsewhere. Root ignores it.
if [[ $EUID != 0 && -n "${WEB_TMUX_LOGIND_DIR:-}" ]]; then
  dir=$WEB_TMUX_LOGIND_DIR
  PATH=${WEB_TMUX_TEST_PATH:-$PATH}
fi
file=$dir/webtmux-stay-awake.conf
targets=(sleep.target suspend.target hibernate.target hybrid-sleep.target)

case "$#:${1:-}" in
  1:on)
    mkdir -p "$dir"
    # Closing the lid locks the screen, since the laptop no longer sleeps.
    printf '[Login]\nHandleLidSwitch=lock\nHandleLidSwitchExternalPower=lock\nHandleLidSwitchDocked=ignore\n' > "$file"
    chmod 0644 "$file"
    systemctl mask "${targets[@]}"
    ;;
  1:off)
    rm -f "$file"
    systemctl unmask "${targets[@]}"
    ;;
  *)
    echo "usage: webtmux-awake on|off" >&2
    exit 1
    ;;
esac
systemctl reload systemd-logind || echo "webtmux: restart the computer to apply the lid setting" >&2
