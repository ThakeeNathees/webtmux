# webtmux

A browser GUI for many terminal sessions at once, on your computer and your phone. Terminals are grouped by task, for example a coding agent and a reviewing agent working on one issue. Each terminal is a window you can dock, tab, float and maximize. Sessions live in tmux, so they keep running when the browser closes.

![Workspace: several windows in one group, with agent status in the tabs and the sidebar](docs/screenshots/workspace.jpg)

## Features

- **Groups and windows.** A sidebar of groups. Each group's terminals are windows you can drag to dock, split or stack as tabs, float, or maximize. The layout is saved per group.
- **Real terminals.** xterm.js with WebGL, so box-drawing characters join. JetBrains Mono is bundled. Sessions survive a browser reload and a server restart.
- **Agent status.** Optional hooks for Claude Code and Cursor show each window's state:
  - Working: a spinner.
  - Needs you: an amber dot.
  - Done: a red dot.
  - Error: a warning icon.

  The sidebar shows each group's most urgent state.
- **Keyboard first.** A leader key (`Ctrl+;`), then one key, as in tmux or vim. There's also a command palette to jump to any group or window. All keys can be changed.
- **Memory and CPU.** Machine memory in the sidebar, which turns red above a threshold you set. Memory and CPU per group.
- **Themes.** Dark and light, covering the app and the terminals.
- **Phone access.** Optional, with a password: a touch layout for the same live terminals. See [Use it from your phone](#use-it-from-your-phone).

![Command palette](docs/screenshots/palette.jpg)

## Requirements

- Linux. macOS should work but is untested; memory readings there are approximate.
- Node.js 22 and pnpm 9 or newer.
- tmux 3.2 or newer.
- A desktop or phone browser. The desktop layout was developed and tested in Chrome; other Chromium-based browsers should work, Firefox is untested.
- Optional: Claude Code or Cursor (`cursor-agent`), for agent status.

## Install and run

```sh
git clone https://github.com/ThakeeNathees/webtmux.git
cd webtmux
scripts/install.sh     # build, install a user service, and start it on boot
scripts/update.sh      # pull, rebuild, and restart
scripts/uninstall.sh   # remove the service; groups and settings stay
```

Open http://127.0.0.1:8787. Another port: `PORT=9000 scripts/install.sh`. After `scripts/update.sh`, reload the browser tab.

To run it once in the foreground instead: `pnpm install`, `pnpm build`, then `pnpm start`.

For development, `pnpm dev` runs the same server with hot reload. `pnpm test` runs the test suite. It starts its own servers on ports 8791–8799 and uses temporary files only. It can't run while `pnpm dev` is running in the same folder (Next.js allows one dev server per folder).

## Use it from your phone

Devices on your [Tailscale](https://tailscale.com) network can connect after logging in with a password. By default no other device can. `scripts/setup-tailscale.sh` does the steps below for you.

1. Set a password (12 characters or more):

   ```sh
   scripts/set-password.sh
   ```

2. Install, or reinstall, with network access on:

   ```sh
   WEB_TMUX_HOST=0.0.0.0 scripts/install.sh
   ```

3. Connect the phone to the same tailnet, open `http://<this machine's Tailscale address>:8787` (the Dashboard shows it), and log in.

`scripts/update.sh` keeps this setting. Running `scripts/install.sh` without `WEB_TMUX_HOST` turns it off. To run in the foreground instead: `pnpm build`, then `WEB_TMUX_HOST=0.0.0.0 pnpm start`. Read [Security](#security) before turning this on.

Connections from anywhere else, including your Wi-Fi, are closed before they reach the login page. To also allow a local network you trust, name its range:

```sh
WEB_TMUX_HOST=0.0.0.0 WEB_TMUX_ALLOW=100.64.0.0/10,192.168.1.0/24 scripts/install.sh
```

The list replaces the default, so keep `100.64.0.0/10` (Tailscale) in it. Both the phone's address and this machine's must be inside the ranges.

### Keeping the laptop reachable

The setup script can disable sleep and make closing the lid lock the screen. It can also add the **Keep awake** switch to the Dashboard, which turns this on and off, from the phone too. For that it installs `/usr/local/bin/webtmux-awake` and a sudo rule for only its `on` and `off`. Allowing sleep with the lid closed can put the laptop to sleep right away. `scripts/setup-tailscale.sh --undo` takes back the system settings.

### Turning it off

The switch on the Dashboard, under Tailscale, asks first and then:

- makes webtmux listen on this machine only, so no other device can open it, over Tailscale or Wi-Fi
- logs out every device that was logged in
- disconnects Tailscale for the whole machine

It stays off after restarts and updates, until you switch it on again from this machine. Disconnecting Tailscale needs a one-time permission, which `scripts/setup-tailscale.sh` asks for: a sudo rule that allows only `tailscale up` and `tailscale down`.

### On the phone

- **Screens:** a list of groups, then a group's terminals, then one terminal full screen. Back goes up a level. Settings is the gear on the first screen.
- **Keys:** the keyboard button shows or hides the keyboard. The bar beside it scrolls sideways and has Esc, Tab, Shift+Tab, Ctrl, arrows, Ctrl+C, Enter and a few symbols. Tap Ctrl, then type a letter.
- **Reading:** swipe to scroll. A− and A+ change the text size.
- **Logging in again:** needed after the server restarts.

### Switching between devices

Phone and computer show the same live terminals, one viewer at a time. Opening a terminal on one device shows "Opened elsewhere" on the other. Returning to a device (unlocking it, or switching back to the browser) takes the terminal back; if its page never lost focus, press **Take over**. The terminal resizes to the device that holds it.

## Using it

On a computer:

- **Groups:**
  - "+" next to Groups creates one; it starts with a terminal.
  - Click the selected group's name to rename it. Drag groups to reorder them.
  - The "…" menu sets a start directory or deletes the group. Deleting lists what is still running first.
- **Windows:**
  - "+ Terminal" adds one. Double-click a tab to rename it; an unnamed window is titled after its running command.
  - Closing a window asks first only when something is running in it.
- **Leader key:** press `Ctrl+;`, then one key:

  | Key | Action |
  |---|---|
  | `h` `j` `k` `l` | Focus the window to the left, below, above, right (repeat `l l` without the leader) |
  | `H` `J` `K` `L` | Move the window |
  | `1` … `9` | Jump to a group |
  | `c` / `v` / `s` | New terminal as a tab / to the right / below |
  | `q` | Close the window |
  | `z` | Maximize or restore |
  | `:` | Command palette |

  Pressing the leader twice sends it to the terminal. Change the leader and the keys in Settings → Shortcuts.
- **Settings** (sidebar, bottom) covers:
  - theme
  - terminal font size, cursor, scrollback, shell and default start directory
  - memory alert
  - agent hooks and shortcuts

## Agent status hooks

Agent status is opt-in: Settings → Agent hooks → Install, per agent. Before anything is written, a preview shows exactly what changes.

- **What changes:**
  - Claude Code: entries in `~/.claude/settings.json` for six events (`UserPromptSubmit`, `PostToolUse`, `PermissionRequest`, `Stop`, `StopFailure`, `SessionEnd`).
  - Cursor: entries in `~/.cursor/hooks.json` (`beforeSubmitPrompt`, `stop`, `sessionEnd`).
  - Each entry runs `~/.local/share/web-tmux/hook.sh`.
- **What doesn't:**
  - Your other hooks and settings are kept.
  - Only entries carrying the `# web-tmux-hook` marker are ever changed.
  - A file that isn't valid JSON is refused and left as it is.
  - The last 3 versions are kept as `*.web-tmux-backup-*`.
  - Symlinked files are written through the link.
- **What the script does:**
  - It always exits 0 and prints nothing, so it can never block or approve an agent's action.
  - It exits at once unless the agent runs inside a webtmux terminal. Otherwise it sets three tmux pane options (`@wt_state`, `@wt_agent`, `@wt_at`), which the server reads every 2 seconds.
- **Updates:** installed entries are refreshed when webtmux starts.
- **Removing:** Settings → Agent hooks → Remove takes out only webtmux's entries.
- **Running agents:** agents that were already running pick up hooks after they restart.

## Files

| What | Where |
|---|---|
| Groups, window names, layouts | `~/.local/state/web-tmux/state-<port>.json` |
| Settings | `~/.config/web-tmux/settings.json` |
| Network password (hashed) | `~/.config/web-tmux/auth.json` |
| Hook script | `~/.local/share/web-tmux/hook.sh` |
| tmux socket | `/tmp/web-tmux-<uid>-<port>.sock` |

The `XDG_STATE_HOME`, `XDG_CONFIG_HOME` and `XDG_DATA_HOME` variables are respected. Versions before the redesign kept state in the temp directory. It is copied over on first start, and sessions still running on the old socket keep working until they end.

## Security

- Every terminal is a shell as your user. By default the server listens on 127.0.0.1 only.
- With `WEB_TMUX_HOST=0.0.0.0`, devices on your tailnet (and any range in `WEB_TMUX_ALLOW`) need the password; this machine, over 127.0.0.1, doesn't. The server won't start this way without one. It is stored as a salted hash in `~/.config/web-tmux/auth.json`, and failed logins are limited to 10 a minute per address.
- Access is plain HTTP. Tailscale encrypts it on the way. On a network added through `WEB_TMUX_ALLOW`, anyone who can capture traffic can read the password and everything you type. Never forward the port to the internet.
- Anything that forwards other devices' connections to 127.0.0.1 counts as this machine and skips the password: a reverse proxy, `tailscale serve`, or Tailscale in userspace-networking mode. Don't use them with webtmux.
- API and terminal requests need a random cookie, and requests from other origins are refused. Each device gets its own login, which lasts 7 days at most.
- Changing the password, restarting the server, or switching the connection off on the Dashboard logs other devices out.
- Agent hooks run for every Claude Code or Cursor session on the machine, but only act inside webtmux terminals (see above).

## Known issues

- `Ctrl+W` closes the browser tab in a normal Chrome tab, which can surprise vim users. Sessions keep running. An installed app window, or fullscreen with Keyboard Lock, may pass it through; this is untested.
- `Ctrl+;` as the leader is confirmed only on the developer's machine. Some input methods use it; you can change the leader in Settings.
- Cursor shows no "Needs you" state yet, because no hook signal for it was found.
- macOS memory and CPU readings are approximate and untested.
- The phone layout has been tested with touch emulation in Chrome, and not across phone models and keyboards.

## License

MIT. See [LICENSE](LICENSE).

Third-party licenses: JetBrains Mono is under the SIL Open Font License 1.1. Next.js optionally installs `sharp`, whose prebuilt libvips binary is LGPL-3.0. Everything else used at runtime is MIT, Apache-2.0, ISC or BSD (see `pnpm licenses list --prod`).
