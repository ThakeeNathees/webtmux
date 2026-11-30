#!/usr/bin/env bash
# Remove the user service. Groups, settings and the checkout stay.
set -euo pipefail
source "$(dirname "$0")/common.sh"
need systemctl
echo "webtmux: Tailscale and sleep settings are not touched here. To undo them: scripts/setup-tailscale.sh --undo"

if [[ ! -f "$UNIT_FILE" ]]; then
  echo "webtmux: service is not installed"
  exit 0
fi

systemctl --user disable --now "$UNIT_NAME.service"
rm -f "$UNIT_FILE"
systemctl --user daemon-reload
systemctl --user reset-failed "$UNIT_NAME.service" 2>/dev/null || true
echo "webtmux: service removed. Groups and settings were left in place."
