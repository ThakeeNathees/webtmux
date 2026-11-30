#!/usr/bin/env bash
# Sets the password that other devices on the network log in with.
# Usage: scripts/set-password.sh   (or pipe the password on stdin)
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ -t 0 ]]; then
  printf 'New password: ' >/dev/tty
  IFS= read -rs first </dev/tty
  printf '\n' >/dev/tty
  printf 'Again: ' >/dev/tty
  IFS= read -rs second </dev/tty
  printf '\n' >/dev/tty
  [[ "$first" == "$second" ]] || { echo "webtmux: passwords do not match" >&2; exit 1; }
  password=$first
else
  # read reports failure on a last line with no newline, but still fills the variable.
  password=
  IFS= read -r password || true
fi

# The hash lives in src/lib/auth.js. Passing it on stdin keeps it out of the process list.
printf '%s' "$password" | node -e '
const auth = require("./src/lib/auth");
let text = "";
process.stdin.on("data", (chunk) => { text += chunk; });
process.stdin.on("end", async () => {
  try {
    console.log(`Password saved to ${await auth.setPassword(text)}`);
  } catch (err) {
    console.error(`webtmux: ${err.message}`);
    process.exit(1);
  }
});
'
