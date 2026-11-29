# webtmux

A browser GUI for many terminal sessions at once. Terminals are grouped by task, for example a coding agent and a reviewing agent working on one issue. Each terminal is a window you can dock, tab, float and maximize. Sessions live in tmux, so they keep running when the browser closes.

![Workspace: a group with three windows, agent status in tabs and the sidebar](docs/screenshots/workspace.jpg)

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
- **GitHub.** Open issues of your repositories. "Work on this" creates a group named after the issue, with its terminal in the repo's folder.
- **Themes.** Dark and light, covering the app and the terminals.

![Command palette](docs/screenshots/palette.jpg)

## Requirements

- Linux. macOS should work but is untested; memory readings there are approximate.
- Node.js 22 and pnpm 9 or newer.
- tmux 3.2 or newer.
- A desktop browser. Developed and tested in Chrome; other Chromium-based browsers should work, Firefox is untested.
- Optional: the GitHub CLI (`gh`), signed in, for the GitHub page.
- Optional: Claude Code or Cursor (`cursor-agent`), for agent status.

## Install and run

```sh
git clone <this repository> webtmux
cd webtmux
pnpm install
pnpm build
pnpm start
```

Open http://127.0.0.1:8787. Use another port with `PORT=9000 pnpm start`.

For development, `pnpm dev` runs the same server with hot reload. `pnpm test` runs the test suite. It starts its own servers on ports 8791–8799 and uses temporary files only. It can't run while `pnpm dev` is running in the same folder (Next.js allows one dev server per folder).

## Using it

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
  - agent hooks, repositories and shortcuts

![GitHub page in the light theme](docs/screenshots/github-light.jpg)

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
| Hook script | `~/.local/share/web-tmux/hook.sh` |
| tmux socket | `/tmp/web-tmux-<uid>-<port>.sock` |

The `XDG_STATE_HOME`, `XDG_CONFIG_HOME` and `XDG_DATA_HOME` variables are respected. Versions before the redesign kept state in the temp directory. It is copied over on first start, and sessions still running on the old socket keep working until they end.

## Security

- The server listens on 127.0.0.1 only and is meant for your own machine. Don't expose it on a network: every terminal is a shell as your user.
- API and terminal requests need a random per-start cookie, and requests from other origins are refused.
- The GitHub page uses your existing `gh` session and runs `gh` without a shell, so search text can't become a command.
- Agent hooks run for every Claude Code or Cursor session on the machine, but only act inside webtmux terminals (see above).

## Known issues

- `Ctrl+W` closes the browser tab in a normal Chrome tab, which can surprise vim users. Sessions keep running. An installed app window, or fullscreen with Keyboard Lock, may pass it through; this is untested.
- `Ctrl+;` as the leader is confirmed only on the developer's machine. Some input methods use it; you can change the leader in Settings.
- Cursor shows no "Needs you" state yet, because no hook signal for it was found.
- macOS memory and CPU readings are approximate and untested.

## License

MIT. See [LICENSE](LICENSE).

Third-party licenses: JetBrains Mono is under the SIL Open Font License 1.1. Next.js optionally installs `sharp`, whose prebuilt libvips binary is LGPL-3.0. Everything else used at runtime is MIT, Apache-2.0, ISC or BSD (see `pnpm licenses list --prod`).
