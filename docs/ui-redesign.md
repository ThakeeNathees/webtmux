# UI redesign plan

**Status: final, approved by the owner on 2026-11-29.** Phase 0 (verification): the agent's part was done on 2026-11-29. The owner's keyboard checks are still open (section 10). They don't block anything: the leader is built in phase 7, and `Ctrl+W` is a known gap. All phases (1–14) done and committed on 2026-11-29. Open with the owner: the project license (phase 13) and the phase 0 keyboard checks (section 10). Progress is the checklist under the table in section 7.

**Working agreement:** at the end of a phase the agent ticks its box in section 7, updates this status line, writes notes for the next phase in section 10, and commits the phase. Since 2026-11-29 the owner has asked the agent to commit each finished phase and carry on to the next, stopping only for real decisions. A new session starts by reading this file, sections 7 and 10 first.

Tags:
- **[Decided]** asked for or agreed by the owner.
- **[Default]** chosen to fill a gap, and accepted when the owner finalized the plan.
- **[Verify]** needs a test before we rely on it. If a test fails, revisit that item with the owner.

## 1. Goal

- Managing many terminal sessions has become hard. This app is the GUI for managing them. **[Decided]**
- Typical use: a coding agent and a reviewing agent (Claude Code and Cursor, both interactive) grouped per task. **[Decided]**
- A product that can be open sourced: rich, polished, minimal, no bloat. **[Decided]**
- Worktrees are managed by the owner, not by the app. **[Decided]**
- Name: `web-tmux` everywhere. The code's `web-termux` is renamed (Termux is an Android app). **[Default]**

## 2. Today

- Left rail of groups. The selected group shows all its terminals in an auto-sized grid.
- API: create and delete only. No rename, no saved layout.
- Remove group uses a browser `confirm()`. Closing a terminal kills it immediately.
- Every shell starts in `~`.
- Saved state lives in the OS temp directory.
- Terminals use the default xterm.js renderer with `"DejaVu Sans Mono"`.

## 3. UI

### Components
- shadcn (or a similar React library). No hand-built components unless small and simple. **[Decided]**
- Dockview for windows, themed to match shadcn. **[Default]**
- Tailwind is added. shadcn is set up for JavaScript. **[Default]**
- No browser alerts, confirms or prompts. Modals only. **[Decided]**

### Look
- Rich, polished, minimal dashboard. **[Decided]**
- Layered dark surfaces, thin borders, soft shadows on floating windows, one accent, subtle motion, dense spacing. **[Default]**
- Themes are decoupled from components and switchable in Settings. Ship a default, add more later. **[Decided]**
- A theme is one set of tokens covering the app and the terminal colors. Ship one dark and one light theme. **[Default]**

### App shell
```
┌──────────────┬───────────────────────────────────────────────┐
│ ◧ web-tmux   │ api-refactor ✎                   + Terminal   │
│ ⌕ Search     ├────────────────────────┬──────────────────────┤
│              │ [claude ●] [shell]  ✕  │ [cursor ●]        ✕  │
│ GROUPS     + │                        │                      │
│▌api-refactor●│                        │                      │
│  web-ui     ●│                        ├──────────────────────┤
│  infra       │                        │ [tests]           ✕  │
│              │                        │                      │
│ GitHub       │                        │                      │
│ ⚙ Settings   │                        │                      │
└──────────────┴────────────────────────┴──────────────────────┘
```
- Keep the group sidebar. **[Decided]**
- GitHub entry in the sidebar. **[Decided]** Settings below it, opening a full page. **[Default]**
- Sidebar collapses to icons. **[Default]**
- Command palette to jump to a group or window, or run an action. **[Default]**
- First run: a "Create your first group" screen with an optional hook install. **[Default]**
- Desktop browser only. **[Default]**

### Windows (inside a group)
- Each terminal looks like a real window with a title bar and close button. **[Decided]**
- Windows can be dragged, docked and arranged inside the group. **[Decided]**
- Tabs, floating windows and a maximize button. **[Default]**
- A window is titled after its running command until the owner renames it by double-clicking the title. **[Default]**

### Terminal font
- Box-drawing characters join with no gaps. **[Decided]**
- Use the xterm.js WebGL renderer, which draws box characters itself. The default renderer is the likely cause of the gaps. **[Default]** Verified in phase 0: the DOM renderer leaves gaps even with JetBrains Mono, and WebGL joins them with any font. Use `@xterm/addon-webgl@0.18.0` (0.19 targets xterm 6).
- Bundle JetBrains Mono and load it before opening a terminal. **[Default]** Phase 0 found that neither DejaVu Sans Mono nor JetBrains Mono is installed on the owner's machine, so today's terminal falls back to Nimbus Mono PS.
- Turn the tmux status bar off per session. It currently shows inside every window. **[Default]**
- WebGL for visible terminals only, with a fallback, because browsers limit active contexts. **[Default]** Verified in phase 0: Chrome 144 keeps 16 contexts and drops the oldest. Disposing the addon on `onContextLoss` falls back to the DOM renderer with content intact.

### Status indicators
- Red dot on a sidebar group when any agent in it is done. **[Decided]**
- Indication in the window title bar. **[Decided]**
- Done, Needs you and Error each show an indication. **[Decided]** Their behavior will be refined later. **[Decided]**

| State | Indication | Tag |
|---|---|---|
| Done | Red dot | **[Decided]** |
| Needs you | Amber pulsing dot | **[Default]** |
| Error | Warning icon | **[Default]** |
| Working | Small spinner | **[Default]** |
| Idle | Nothing | **[Default]** |

- A group shows its most urgent state: Needs you, Error, Done, Working. **[Default]**
- Done and Error clear when the window is focused. They are not raised for a focused window while the page is visible. If the browser tab is hidden they are raised, and clear when the owner returns. Needs you clears when the agent resumes. **[Default]**

### Memory indicator
- Memory usage is visible in the app, because running several projects at once can freeze the owner's laptop. **[Decided]**
- The whole component turns red when usage is above a threshold. The threshold is set in Settings, default 90%. **[Decided]**
- It shows the whole machine's memory, not only web-tmux's. **[Default]**
- It shows a percentage with a progress bar. **[Decided]**
- It sits in the sidebar above GitHub and Settings, and stays visible when the sidebar is collapsed. **[Default]**

```
│ Memory      72% ▓▓▓▓▓▓▓░░░ │   normal
│ ⚠ Memory    93% ▓▓▓▓▓▓▓▓▓░ │   whole block red
```
- Above the threshold it also shows a warning icon, so the alert doesn't rely on color alone. **[Default]**
- Hovering shows used and total memory, and swap. **[Default]**
- Usage is `(MemTotal - MemAvailable) / MemTotal` from `/proc/meminfo`, refreshed every few seconds. **[Default]**
- macOS needs its own reading. **[Verify]** Phase 6a falls back to `os.totalmem()`/`os.freemem()`, marked `approximate`, untested; `freemem` on macOS undercounts reclaimable memory.

### Per-group usage
- Each group in the sidebar shows its memory as a percentage in small text below its name, with CPU beside it. **[Decided]**

```
│▌api-refactor            ● │
│   mem 10% · cpu 4%        │
│  web-ui                   │
│   mem 3% · cpu 0%         │
```
- Both are shares of the whole machine, so 100% CPU means all cores busy. **[Default]**
- Measured over every process started under the group's terminals. Memory uses PSS, so shared memory isn't counted twice. CPU is the change between two readings. **[Default]**
- Refreshed every 5 to 10 seconds. **[Default]**
- Hovering shows the breakdown per terminal and memory in GB. **[Default]**
- Processes that detach from the terminal (Docker containers, background services) are not counted, so group figures don't add up to the machine total. **[Default]**
- Hidden when the sidebar is collapsed. **[Default]**
- macOS needs its own reading. **[Verify]** Phase 6a falls back to `ps` RSS and `%cpu` (a decaying average), marked `approximate`, untested.

## 4. Behavior

### Groups
- Clicking a group name renames it. **[Decided]**
- Clicking an unselected group selects it. Clicking the selected group's name (sidebar or header) edits it in place. Enter saves, Esc cancels. **[Default]**
- A new group always starts with one fresh terminal. **[Decided]**
- A group can hold terminals running in different folders. **[Decided]**
- New groups go at the bottom. Drag to reorder. No automatic reordering. **[Default]**
- Delete from the group's menu. A modal lists what is still running. **[Default]**

### Closing a window
- Confirm if anything is running (agent, vim, etc.). Close immediately if it is only an idle shell. **[Decided]**
- Check: the pane's foreground command is not the shell, or the shell has child jobs (catches suspended vim and background jobs). The modal names them. **[Default]**
- Shell prompt plugins and similar helpers can run as child processes. They must not trigger the modal. Phase 0 result: helpers that last a short time are filtered by taking two readings about 400 ms apart and counting only what appears in both. Helpers that keep running as children of the shell (a coproc, zsh's gitstatusd) look exactly like background jobs, so they need a small ignore list by command name (section 10).

### Start directory
- `~` by default, changeable in Settings. **[Decided]**
- Order: group directory, then the Settings default, then `~`. **[Default]**
- The group directory can be set from the group menu, and is filled in for groups made from GitHub. **[Default]**
- A missing directory falls back to the next one and says so. **[Default]**

### Persistence and reconnecting
- Each group's docking, tabs and sizes are saved on the server. **[Default]**
- Settings go in `~/.config/web-tmux/`, state in `~/.local/state/web-tmux/`. Existing state is migrated from the temp directory. The tmux socket stays on a short path. **[Default]**
- After a reboot, tmux sessions are gone. Groups, names and directories remain, and each empty group offers a new terminal. Running programs are not restored. **[Default]**
- Opening the app in a second tab: the newest viewer takes the terminal, and the old one says "Opened elsewhere" with a **Take over** button. **[Default]**

### Keyboard (vim style)
- Vim-style bindings. **[Decided]**
- A leader key, `Ctrl+;` by default, followed by one plain key. `Ctrl` does not need to be held for the second key. **[Decided]**
- The leader and the bindings are configurable in Settings, with defaults. **[Decided]**

Default bindings **[Default]**

| After the leader | Action |
|---|---|
| `h` `j` `k` `l` | Move focus between windows |
| `H` `J` `K` `L` | Move the window |
| `1`…`9` | Jump to a group |
| `c` | New terminal |
| `v` / `s` | New terminal to the right / below |
| `q` | Close window (same confirmation as the close button) |
| `z` | Maximize or restore |
| `:` | Command palette |

How it works **[Default]**
- Every key goes to the terminal except the leader. After the leader, the app takes exactly one key, then returns to normal.
- If `Ctrl` is still held on that key, it counts as the same command.
- A badge shows that the app is waiting. `Esc`, an unknown key or about 1 second cancels, and nothing is typed into the terminal.
- Focus moves repeat within a short window (`leader l l`). Repeat can be turned off.
- Pressing the leader twice sends it to the terminal, for leaders a terminal can receive.
- Lists and the palette also accept `Ctrl+j` and `Ctrl+k`.
- Editing: record a new key per action, warn on duplicates, reset one or all to defaults.
- Match keys so that non-US layouts work. **[Verify]** Pending owner, see section 10.
- `Ctrl+;` needs testing in Chrome and Firefox, and some Linux input methods use it. **[Verify]** Pending owner, see section 10.

#### Key hint popup (last phase)
- After the leader, a popup in the bottom right lists the keys and what they do, like Helix, so nothing has to be memorized. **[Decided]**
- Built last, as polish. **[Decided]**

```
                          ┌─ Leader ──────────────────────┐
                          │ h j k l   Move focus          │
                          │ H J K L   Move window         │
                          │ 1-9       Jump to group       │
                          │ c         New terminal        │
                          │ v / s     Split right / below │
                          │ q         Close window        │
                          │ z         Maximize or restore │
                          │ :         Command palette     │
                          └───────────────────────────────┘
```
- It reads the current bindings, so custom keys show correctly. **[Default]**
- It replaces the waiting badge. It opens as soon as the leader is pressed and stays until a key or `Esc`, so the 1 second timeout no longer applies while it is shown. **[Default]**
- It floats over the terminals without resizing them or taking their focus. **[Default]**
- It can be turned off in Settings, which brings back the badge and timeout. **[Default]**

### Settings

| Section | Contents | Tag |
|---|---|---|
| Appearance | Theme | **[Decided]** |
| Terminal | Default start directory | **[Decided]** |
| Terminal | Font size, cursor style, scrollback, shell | **[Default]** |
| Agent hooks | Install and remove, per agent | **[Decided]** |
| General | Memory alert threshold, default 90% | **[Decided]** |
| Shortcuts | Change the leader and bindings, reset to defaults | **[Decided]** |
| Shortcuts | Turn the key hint popup on or off (phase 14) | **[Default]** |
| Repositories | GitHub repo to local directory | **[Decided]** need, **[Default]** shape |

Left out: accounts, home dashboard, usage charts, plugins, launch presets. **[Default]**

## 5. Agent status and hooks

- Install and remove Claude Code and Cursor hooks from the app, with no manual setup. **[Decided]**
- Installed hooks update automatically when the app starts. **[Decided]**
- Show which window an agent is running in. **[Decided]**
- Settings entries call a script owned by web-tmux. It runs `tmux set-option -p -t "$TMUX_PANE" @wt_state <state>`. The server reads this in its 2 second poll and maps pane to session to window. **[Default]**
- Touch only web-tmux entries, keep a backup, refuse files that can't be parsed, preview in a modal on first install and on remove. **[Default]**
- Agents outside web-tmux are ignored. **[Default]**

### Test results
Claude Code 2.1.332, cursor-agent 2026.11.22-e9042b2, tmux 3.5a, with project-level hook files in a scratch folder.

| Finding | Result |
|---|---|
| Hooks receive `TMUX_PANE` and can tag the pane | Verified, both agents |
| Without `TMUX_PANE`, the pane is found through parent processes | Verified, both agents |
| Cursor also runs Claude hooks (double firing) | Verified |
| Claude permission wait: `PermissionRequest`, then `Notification` about 6 s later | Verified |
| Cursor permission wait | No prompt appeared, commands ran automatically. Not tested |
| Cursor in print mode (`cursor-agent -p`), phase 9 | Only `sessionEnd` fires (payload has `final_status`); `beforeSubmitPrompt` and `stop` fire in interactive runs only. Hook commands run through a shell, with `TMUX_PANE` set |
| Claude interrupt (Esc, Ctrl-C) | No `Stop` fires |
| Cursor interrupt | `stop` `aborted`, then `stop` `error` about 20 ms later |
| Claude `StopFailure` | Could not be reproduced |
| Claude `AskUserQuestion` (phase 0, bypass permissions on) | `PreToolUse` then `PermissionRequest` with `tool_name` `AskUserQuestion` at once, `Notification` `permission_prompt` 6 s later, and `PostToolUse` when answered. Works as "Needs you" |
| Claude `Stop` with a background task (phase 0) | `Stop` carries `background_tasks: [{status: "running", …}]`. When the task ends, Claude resumes on its own: `UserPromptSubmit`, then `Stop` with `background_tasks: []` |
| Claude `SubagentStop` | Fired once after a normal `Stop` with an empty `agent_type`. Ignore it for state |

### Mapping

| State | Claude Code | Cursor |
|---|---|---|
| Working | `UserPromptSubmit`, `PostToolUse` | `beforeSubmitPrompt` |
| Needs you | `PermissionRequest` (also fires for `AskUserQuestion`, verified) | No signal found |
| Done | `Stop` | `stop` `completed` |
| Error | `StopFailure` **[Verify]** | `stop` `error`, unless it follows `aborted` |
| Idle | `SessionEnd` | `sessionEnd`, `stop` `aborted` |

Rules **[Default]**
- Ignore Claude hook events whose input contains `cursor_version`.
- Claude interrupt fallback: if `Esc` or `Ctrl+C` is typed in a Working window, show Idle. The next hook event corrects it if the agent is still running.
- Cursor shows no "Needs you" until a signal is confirmed.
- If `Stop` reports running background tasks (`background_tasks` has an entry with `status: "running"`), stay Working. Verified in phase 0.

Hook script safety. Installed hooks run in **every** Claude and Cursor session on the machine. **[Default]**
- Always exit 0 and print nothing to stdout. A hook's exit code or output can block or approve an agent's action.
- Exit at once unless the pane belongs to web-tmux's tmux socket, including in the parent process fallback.
- Time out quickly, so a hung tmux call never stalls the agent.
- Live at a stable path outside the repo (`~/.local/share/web-tmux/`). The settings entry checks the script exists (`[ -x … ]`) and still exits 0 if it doesn't.

## 6. GitHub

- A GitHub page from the sidebar: select a repo, see its issues, create a group to work on an issue. **[Decided]**
- Per-repo local directory, so the group's terminals start there. **[Decided]**
- Use the `gh` and `git` CLIs. **[Decided]**
- The repo list is what the owner adds in Settings (repo plus local directory). **[Default]**
- Show open issues, with search. **[Default]**
- The group is named from the issue number and title, within the 40 character limit. If the issue already has a group, open it. **[Default]**
- The app creates no branches or worktrees and sends nothing to an agent. **[Default]**
- Clear messages when `gh` is missing or signed out. **[Default]**
- PR status and other repo information come later. It differs per terminal folder, not per group. **[Decided]** to define later.

## 7. Phases

UI and function are separate. One phase at a time, each ending with the app working and `pnpm test` passing. The order is **[Default]**.

| Phase | Type | Contents | Done when |
|---|---|---|---|
| 0 | Verify | Every **[Verify]** item that can be tested before building (the rest in the phase that builds it), the `Ctrl+W` gap in section 8, and the leader in Firefox and Chrome on Linux | Each has a result written here |
| 1 | UI | shadcn, theme tokens, default theme, app shell, sidebar, modal replacing `confirm()`, font and renderer, status bar off, rename display text and package to `web-tmux` (not file paths) | Today's features in the new look; box characters join |
| 2 | UI | Dockview windows: title bar, close, drag, dock, tabs, float, maximize; terminal effect no longer depends on the session name | Windows rearrange without reconnecting |
| 3 | Function | Durable storage and migration, including the `web-termux` socket and state paths without losing live sessions (also used by `test/check.js`); APIs for group and window rename, running command, group with terminal, running check, layout, group order and directory; takeover notice from server | API tests pass; data survives a restart |
| 4 | UI | Inline group and window rename, command-based window titles, close and delete modals, restored layout, group ordering, "Opened elsewhere" | Phase 3 works in the app |
| 5 | Function | Settings store, start directory, terminal options | Settings persist and apply to new terminals |
| 6 | UI | Settings page, light theme, theme switching | Phase 5 is editable in the app |
| 6a | Function | Memory reading and API, saved alert threshold, per-group memory and CPU | Machine usage matches `free`; a busy process shows up in its group |
| 6b | UI | Memory indicator, red state, threshold in Settings, usage text under each group | It turns red above the set value and updates without a reload |
| 7 | Function | Leader key, default bindings, saved custom bindings | Navigation without a mouse; typing in vim is unaffected |
| 8 | UI | Command palette, waiting badge, shortcut editor in Settings, first-run screen | Bindings can be changed in the app; any group or window reachable from the palette |
| 9 | Function | Hook install, remove, auto update; status from tmux | Status in the API; existing user hooks intact |
| 10 | UI | Hook cards, sidebar and title bar indicators | Done in a hidden group shows on sidebar and window |
| 11 | Function | `gh` and `git` integration, repo directories, group from issue | An issue creates a group whose terminal starts in the repo |
| 12 | UI | GitHub page and sidebar entry | The issue flow works in the app |
| 13 | Release | README, screenshots, license check, notes on security and what hooks change | A new user can install and run it from the README |
| 14 | UI | Key hint popup after the leader, with its on/off setting | Every current binding is listed, including custom ones |

The first-run screen's hook install is added in phase 10. The GitHub sidebar entry appears in phase 12.

### Progress

- [ ] Phase 0: Verify (results in section 10). Agent part done; owner checks 1–6 in section 10 still open. They don't block phase 1.
  - [x] WebGL renderer joins box characters
  - [x] WebGL context limit and DOM fallback
  - [x] Dockview keeps panel content mounted
  - [x] Close-window running check, prompt helpers
  - [x] Claude `AskUserQuestion` as "Needs you"
  - [x] Claude `Stop` with background tasks
  - [x] Linux input method does not take `Ctrl+;` (this machine, from config; owner step 1 confirms it with real keypresses)
  - [ ] Leader `Ctrl+;` in Chrome, with real keypresses: **owner**
  - [x] Leader in Firefox: skipped by the owner on 2026-11-29 (Firefox is not a target for now)
  - [ ] Non-US layout: **owner**, optional
  - [ ] `Ctrl+W` in a tab, an app window, and fullscreen with Keyboard Lock: **owner**
  - [ ] Claude `StopFailure`: still not reproducible on demand (phase 9); mapped to Error anyway
  - [ ] Cursor permission wait: not retested in phase 9 (needs an interactive Cursor run with approval on); Cursor still shows no Needs you
  - [ ] macOS memory readings: not testable on Linux, moved to phase 6a
- [x] Phase 1: UI foundation, shell, font and renderer (notes in section 10)
- [x] Phase 2: Dockview windows (notes in section 10)
- [x] Phase 3: Durable storage and APIs (notes in section 10)
- [x] Phase 4: Rename, modals, layout restore (notes in section 10)
- [x] Phase 5: Settings store (notes in section 10)
- [x] Phase 6: Settings page and themes (notes in section 10)
- [x] Phase 6a: Memory and CPU readings (notes in section 10)
- [x] Phase 6b: Memory indicator UI (notes in section 10)
- [x] Phase 7: Leader key and bindings (notes in section 10)
- [x] Phase 8: Palette, badge, shortcut editor, first run (notes in section 10)
- [x] Phase 9: Agent hooks and status (notes in section 10)
- [x] Phase 10: Status indicators UI (notes in section 10)
- [x] Phase 11: GitHub integration (notes in section 10)
- [x] Phase 12: GitHub page (notes in section 10)
- [x] Phase 13: Release (notes in section 10; project license still to be chosen by the owner)
- [x] Phase 14: Key hint popup (notes in section 10)

### Later
- Handoff between agents (coder to reviewer): parked. **[Decided]**
- Notifications and sounds, more themes, PR and repo status, launch presets.

## 8. Known gaps and risks

| Gap | Effect | Plan |
|---|---|---|
| `Ctrl+W` closes the browser tab | A vim user pressing it loses the view (sessions survive) | **[Verify]** whether an installed app window passes it through (secondary sources disagree). Fullscreen with Keyboard Lock is reported to work in Chromium. A leave-page warning is a browser dialog, so it needs the owner's approval. Pending owner, see section 10 |
| Cursor permission wait | No "Needs you" for Cursor | Retest with command approval turned on |
| Claude runs with permissions bypassed on the owner's machine | Permission-based "Needs you" will be rare | Confirm `AskUserQuestion` works as a signal |
| Claude interrupt fallback is a guess from keystrokes | The dot can be briefly wrong | Refine with the indicator behavior later |
| Agent hooks can change between versions | Status can silently stop working | Record tested versions; show last event time per agent in the hook card |
| Switching groups reattaches terminals | Brief redraw, only recent scrollback replayed | Kept in phase 2: the dock is rebuilt per group, and the arrangement is restored from memory. Keeping every group mounted (hidden) would avoid the reattach; decide with the owner |

## 9. Technical constraints

- One viewer per session: a new connection closes the old one (`server.js`, `bindClient`).
- Unmounting a pane drops its WebSocket. Dockview must keep panel content mounted when tabbed, moved or floated. Verified in phase 0 with `dockview-react@8.10.0` and React 19 (section 10).
- The terminal effect depends on the session name, so renaming reconnects. Fixed in phase 2: it depends on the session id only.
- New features need API routes and saved state (`src/lib/api.js`, `src/lib/termux.js`).
- Unix socket paths are limited to 108 bytes.
- The browser loads state once and does not refresh it. Memory and CPU usage (phase 6b) and agent status (phase 10) need polling or a push from the server.
- Limits: 24 sessions, 40 groups.
- Localhost only.

## 10. Phase notes

### Phase 0 results (2026-11-29)

Tested on Arch Linux, GNOME on Wayland, ibus, Chrome 144, xterm.js 5.5.0, tmux 3.5a, Claude Code 2.1.332. Spike code was temporary and is not in the repo. The manual key test page is `test/manual/keys.html`.

**Terminal rendering.** The same box-drawing sample was rendered with four setups: DOM or WebGL, each with the current font stack and with JetBrains Mono. With the DOM renderer, lines break between cells for both fonts. With WebGL every box joins, including rounded corners, double lines, blocks and diagonals. The font is not the cause, the renderer is. Checked by agent screenshot; the owner can confirm by eye in phase 1.

**WebGL contexts.** In Chrome 144, 24 WebGL terminals opened in one page left the first 8 with a lost context, so the limit is 16 and the oldest go first. Disposing the addon in `onContextLoss` redraws that terminal with the DOM renderer and keeps its content. Phase 1/2: load WebGL only for visible terminals, and dispose it when a panel is hidden.

**Dockview (`dockview-react@8.10.0`, React 19).** Each panel held an xterm and a timer standing in for the WebSocket. Tab switches, moving a panel into another group, moving it to a new split, floating, maximizing and restoring never unmounted a panel: 1 mount, 0 unmounts each, and the timers kept running. This holds with the default renderer (`onlyWhenVisible`) too. A hidden tab's element is only detached from the DOM, and xterm with WebGL redraws correctly when it is shown again. Moves were driven through the Dockview API, which drag and drop also uses; check by hand in phase 2. Proposal, not tested: skip fitting a detached terminal and fit it again when it is shown.

**Running check before closing a window.** Tested on a separate tmux socket with `#{pane_pid}`, `#{pane_current_command}` and the shell's child processes:

| Case | Foreground | Children | Result |
|---|---|---|---|
| Idle shell | bash | none | idle, correct |
| vim open | vim | vim | running, correct |
| vim suspended (Ctrl-Z) | bash | vim (state T) | running, correct |
| `sleep 100 &`, also after `disown` | bash | sleep | running, correct |
| Prompt command (`PROMPT_COMMAND="sleep 0.3"`) | sleep for about 300 ms after each prompt | sleep | false positive in 4 of 20 samples |
| Helper that daemonizes (`setsid`) | bash | none | idle, correct |

Bash gives prompt commands and coprocs their own process group, the same as real jobs, so process groups can't separate them. Proposed rule for phase 3, not tested beyond a 300 ms helper: take two readings about 400 ms apart and count a process only if it is in both. A slow git prompt in a big repo may last longer; tune this in phase 3. Ignore children by command name from a short list that starts with `gitstatusd`. The owner's bash has no prompt helpers today.

**Claude hooks.** See the test results in section 5. AskUserQuestion raises "Needs you" through `PermissionRequest` even with permissions bypassed. `Stop` lists running background tasks, so the "stay Working" rule works.

**Input method.** ibus runs here. Its emoji shortcut is `Super+.` and `Super+;`, which is the schema default of the installed ibus (no override, no user setting). So ibus here doesn't take `Ctrl+;`. That was checked from config only; owner step 1 confirms it with real keypresses. Older ibus versions are reported to have used `Ctrl+.` and `Ctrl+;` (not verified), and fcitx can bind keys too. The README should mention this (phase 13).

**Non-US layouts.** Match the leader by `event.code` (`Semicolon`, the physical key) and the following key by `event.key`, so `h j k l` follow the layout's letters. The test page does this.

**Other findings**
- `pnpm test` fails while the owner's dev server runs on :8787, because Next 16 refuses a second dev server in the same folder. Stop the dev server before running tests.
- A tmux socket inside the agent's scratchpad path is over the 108-byte limit. Keep socket paths short (section 9).

### Owner checks left from phase 0

Serve the page and open it in Chrome:
```
python3 -m http.server 8798 --bind 127.0.0.1 --directory test/manual
# http://127.0.0.1:8798/keys.html
```
1. **Leader.** Click in the terminal box and press `Ctrl+;` then `l`. The rows should read "LEADER detected" and "COMMAND after leader: l". Also try holding Ctrl for the second key (`Ctrl+;`, `Ctrl+l`).
2. **Ctrl+W in a tab.** Press `Ctrl+W`. If the tab closes, the gap is confirmed (expected).
3. **Ctrl+W in an app window.** Run `google-chrome-stable --app=http://127.0.0.1:8798/keys.html`, or install the page as an app from Chrome's menu (Cast, save and share → Install page as app), and press `Ctrl+W`. Record whether the window closes or the row "Ctrl+W reached the page" appears.
4. **Ctrl+W in fullscreen with Keyboard Lock.** In a normal tab, click "Fullscreen + Keyboard Lock" and press `Ctrl+W`.
5. **Firefox.** Skipped by the owner.
6. **Non-US layout (optional).** Switch to another layout and repeat step 1.

Write each result here; the agent reads them at the start of phase 1 or phase 7.

### Notes for phase 1
Done in phase 1 (see below).

### Phase 1 results (2026-11-29)

**Built**
- Tailwind 4 (`@tailwindcss/postcss`) and shadcn for JavaScript (`components.json` with `tsx: false`). The components are in `src/components/ui/`: button, input, alert-dialog, dropdown-menu, tooltip and sidebar (with sheet, separator, skeleton and `src/hooks/use-mobile.js`).
- Theme tokens in `src/app/globals.css`, one set per theme, chosen by `<html data-theme="dark">`. The set includes the terminal colors (`--term-*`). `src/lib/terminal-theme.js` reads them into an xterm theme, converting oklch and other CSS colors to hex. Phase 6 adds a light set and switches `data-theme`.
- App shell: the shadcn sidebar collapses to icons, with a group list, a "+" for new groups, a per-group menu (Delete group), and a terminal count. The header has a sidebar toggle, the group name, and an optional name field with "+ Terminal". Empty states have action buttons.
- A modal replaces `confirm()` for deleting a group. It lists the group's terminals. The running check is phase 3. Closing a terminal is still immediate until phase 4.
- Terminals: JetBrains Mono 400 and 700 come from `@fontsource/jetbrains-mono` and are awaited before `term.open`. They use the WebGL renderer (`@xterm/addon-webgl@0.18.0`) and fall back to DOM on context loss. Each window has a title bar and a close button. The scrollbar is thin.
- The tmux status line is off: `hideStatus()` in `termux.js` runs on spawn and on every attach, so existing sessions lose it too.
- Display text was renamed to `web-tmux`: the package name, page title, log line, stderr prefix, and `waitReady` in `test/check.js`. Socket and state paths, `__webTermux`, the `termux` cookie and `TERMUX_TOKEN` stay until phase 3.

**Checked** on a copy of the repo on port 8792, with its own tmux socket. Creating a group, a named terminal and an unnamed one; typing; `exit` removing the pane; the close button; switching groups (reconnect and replay); the delete modal; reload; collapsing the sidebar. A box-drawing sample joins (WebGL, JetBrains Mono loaded, `tmux show -v status` prints `off`). `pnpm test` and `pnpm build` pass on the copy.

**Gotchas for later phases**
- The shadcn CLI (4.22.2) wrote `import { cn } from "cn"` and installed an unrelated npm package named `cn`. That was fixed by hand (`src/lib/utils.js`, with clsx and tailwind-merge). Check imports after every `shadcn add`.
- The shadcn sidebar binds `Ctrl+B` globally. That was removed in `sidebar.jsx`, because every key belongs to the terminal. Check new shadcn components for global key handlers.
- `suppressHydrationWarning` is on `<html>` and `<body>`: a browser extension (ColorZilla) adds attributes and caused a hydration warning.
- Test on a copy (`tar` the repo without `.next` into the scratchpad, then `PORT=8792 node server.js`). The owner's dev server on :8787 blocks a second dev server in the same folder. Don't run `next build` in the repo while it runs.
- A new group still starts empty; "new group with one terminal" is phase 3. Settings, GitHub, search, memory and status dots were left out on purpose.

### Notes for phase 2
- Use `dockview-react@8.10.0` (tested in phase 0). Panels stay mounted through tabs, moves, float and maximize, even with the default renderer.
- Drop `session.name` from the terminal effect's dependencies in `terminal-pane.js`, so renaming doesn't reconnect.
- Dispose WebGL for hidden panels and load it again when they are shown (Chrome keeps 16 live contexts). Proposal, not tested: skip `fit()` while a panel is detached.
- Theme Dockview from the existing tokens in `globals.css`. Don't add new colors.
- After `shadcn add`, check for `from "cn"` imports and global key handlers.
- Phases 0 and 1 were committed on 2026-11-29 (`f3375a7`, `5d8e615`).

### Phase 2 results (2026-11-29)

**Built**
- `src/components/terminal-dock.js` uses `dockview-react@8.10.0`, with one dock per group, keyed by group id.
- Window chrome:
  - Each window's title bar is a Dockview tab with an icon, the name and a close button.
  - Each window header has "Float window", or "Dock window" when floating, and "Maximize", or "Restore" when maximized.
  - Drag a tab to dock, split or make tabs.
- Panels follow the sessions (`sync()`): new sessions open to the right of the active window, gone ones are removed, and titles update.
- The starting arrangement is a two-column grid.
- The arrangement per group is kept in memory (`layouts` map) while the page is open. Switching groups and back restores it, but a reload resets it. Saving it on the server is phase 3/4.
- `src/components/terminal-pane.js` is now only the terminal body:
  - The effect depends on `session.id` only.
  - WebGL is on only while the panel is visible, and is disposed when the panel is hidden or the context is lost.
  - `fit()` runs only when the element is attached and has a size.
  - Making a panel active focuses its terminal.
- `src/components/terminal-grid.js` was renamed to `terminal-area.js`. It holds the empty states and the dock.
- Colors: Dockview's `dockview-theme-abyss-spaced` supplies the layout rules. `.wt-dock` in `globals.css` maps every `--dv-*` color to our tokens. The active window gets a primary-tinted border.

**Checked** on the copy (port 8792):
- **No reconnects while rearranging.** A WebSocket counter stayed at 0 through float, typing in the float, docking back, maximize, restore, dragging a tab into another window, and switching tabs.
- **Hidden tabs:** a hidden tab drops its WebGL context and gets it back when shown, and its boxes still join.
- **Other operations:** adding a terminal opens exactly one new connection. The tab close button, `exit`, closing the last window (empty state), and switching groups and back (same arrangement) all work.
- `pnpm test` and `pnpm build` pass.

**Gotchas**
- Chrome automation (CDP mouse drag) does not fire HTML5 drag and drop, which Dockview uses. Drags were tested by dispatching `dragstart`/`dragover`/`drop` events. The owner should try a real mouse drag.
- React StrictMode (on in Next dev) runs effect cleanups once right after mount. Don't clear refs set in `onReady` from a cleanup. That bug left the dock not updating.
- Header buttons stop `pointerdown` so they don't start a Dockview drag, and they prevent `mousedown` so the terminal keeps focus.

### Notes for phase 3
- Server work only (no UI): durable storage under `~/.config/web-tmux/` and `~/.local/state/web-tmux/`, with migration from the temp directory (keep live sessions, see section 9 for socket length). Then the APIs for:
  - renaming groups and windows
  - the running command
  - creating a group with a terminal
  - the running check (two readings, see phase 0)
  - layout
  - group order and directory
  - the takeover notice
- The layout API should store what `api.toJSON()` returns per group. The client has this in `layouts` in `terminal-dock.js`; phase 4 wires it to the server.
- Phase 2 was committed on 2026-11-29 (`1998ce4`).

### Phase 3 results (2026-11-29)

**Storage and migration** (`src/lib/termux.js`)
- State lives in `~/.local/state/web-tmux/state-<port>.json`, or `$XDG_STATE_HOME`, or `$WEB_TMUX_STATE_DIR` (which tests use). The file has mode 0600 in a 0700 directory, and it has `version: 2`.
- The tmux socket is `/tmp/web-tmux-<uid>-<port>.sock`.
- No settings file yet: `~/.config/web-tmux/` comes with the settings store in phase 5.
- **Migration** runs in this order at boot, so no session is lost:
  1. Use the new socket if a tmux server runs there. Otherwise, if one runs on the old `/tmp/web-termux-<uid>-<port>.sock`, keep using that until it ends (for example at a reboot).
  2. If the new state file doesn't exist, copy the old `/tmp/web-termux-…json` there. The old file is left in place.
  3. Load.
- Old windows named `shell`, the old default, become unnamed and are titled by their command.
- **Unreadable state file:** it is moved aside to `….bad-<time>`, and nothing is killed. Live sessions are adopted into a "Recovered" group. Leftover sessions are killed only when the state file was read correctly or didn't exist.
- Internal names: `globalThis.__webTmux` and env `WEB_TMUX_TOKEN`, renamed from `__webTermux` and `TERMUX_TOKEN`. The cookie stays `termux`, because renaming it would log out open tabs for no gain. The file name `termux.js` stays.

**API** (`src/lib/api.js`, a small route table)

| Method and path | Body | Result |
|---|---|---|
| `GET /api/state` | | `groups: [{id, name, dir, layout}]` in sidebar order. `sessions: [{id, groupId, name, command, title}]`, where `title` is the name, else the running command |
| `POST /api/groups` | `{name?, dir?, terminal?}` | 201 with the group, plus `session` (it starts with one terminal unless `terminal: false`) |
| `PATCH /api/groups/:id` | `{name?, dir?}` | 200. An empty name gives 400. `dir` must be absolute or start with `~/` and must exist; `null` or `""` clears it |
| `PUT /api/groups/order` | `{ids}` | 204, or 400 unless it lists every group exactly once |
| `PUT /api/groups/:id/layout` | `{layout}` | 204. It must be an object no larger than 64 KB (413 if over); `null` clears it |
| `GET /api/groups/:id/running` | | `{busy, sessions: [{…session, running: [{pid, command}]}]}` |
| `POST /api/sessions` | `{groupId, name?}` | 201. `notice` is set when the group's directory was missing and the terminal started in `~` |
| `PATCH /api/sessions/:id` | `{name}` | 200. `""` goes back to the command title |
| `GET /api/sessions/:id/running` | | `{busy, running: [{pid, command}]}` |
| `DELETE` groups and sessions | | as before |

- **Running check:**
  - It takes two `ps -A -o pid=,ppid=,stat=,comm=` readings 400 ms apart and counts processes seen in both.
  - A pane is busy if its process isn't a known shell, or if the shell has a child that isn't on the ignore list (gitstatusd variants).
  - Stopped jobs are shown as `name (stopped)`.
- **Running command:** it comes from one `tmux list-panes -a` call in the existing 2-second poll.
- **Takeover:** when a new viewer opens a session, the old one gets the text frame `{"t":"taken"}` and is closed with code 4001.

**Tests** (`pnpm test`):
- **Migration** (port 8793): a live server on the legacy socket plus legacy state. The session is kept, renamed to unnamed, answers over WebSocket, and new sessions join the legacy server.
- **Corrupt state** (port 8794): the session is kept in "Recovered", and the backup is written.
- **Main flow** (port 8791): every endpoint, the takeover, and a restart that keeps names, directory, layout, order and sessions.
- They ran twice on a copy; nothing was written to `~/.local/state`. `pnpm build` passes. In the browser, a new group opens with one terminal titled `bash`.

**What a restart of the owner's :8787 does:** the server keeps using `/tmp/web-termux-1000-8787.sock`, so every running session stays. It copies `/tmp/web-termux-1000-8787.json` to `~/.local/state/web-tmux/state-8787.json`. After a reboot it moves to the new socket.

**Gotcha:** in tests, a marker sent as part of the command shows up in the shell's echo before Enter runs. Closing the socket at that point can drop the Enter. Use markers the shell computes, such as `echo X_$((1+1))` waiting for `X_2`.

### Notes for phase 4
- The client loads state once. Titles from `command` change while programs run, so poll `/api/state` every 2–5 s or add a push. Phases 6b and 10 need this too, so a small shared poller or an SSE stream is worth it now.
- Debounce layout saves (about 500 ms after `onDidLayoutChange`) to `PUT /api/groups/:id/layout`. Restore from `group.layout` in `onReady`, falling back to the in-memory `layouts` map.
- Closing a window: call `GET /api/sessions/:id/running` first and show the modal only if `busy`, naming the processes. Deleting a group: use `GET /api/groups/:id/running` for the modal list.
- On `{t:'taken'}` or close code 4001, show "Opened elsewhere" with **Take over** (reconnect) instead of treating it as an exit.
- Rename uses `PATCH`, with an empty name going back to the command. Reorder by dragging uses `PUT /api/groups/order`.
- `POST /api/groups` already creates the first terminal; the client doesn't need a second call.

### Phase 4 results (2026-11-29)

**Built**
- **Titles follow the command:** the app polls `/api/state` every 3 s while the page is visible, and right away when it becomes visible again. A window running vim is titled `vim` within a few seconds.
- **Rename** (`src/components/inline-edit.js`: Enter or leaving the field saves, Esc cancels):
  - Group: click the selected group in the sidebar, or the group name in the header, or use the group menu's "Rename". In collapsed mode, a click only selects.
  - Window: double-click the tab title. An empty name goes back to the command title.
- **Closing a window** calls the running check. It closes at once when idle; otherwise a modal names what is running ("Still running: vim").
- **Deleting a group** opens the modal at once and fills in each window's status ("running vim" or "idle") from `/api/groups/:id/running`. The delete button waits for that check.
- **Start directory:** the group menu's "Start directory…" opens a dialog. Server errors such as "directory not found" show inline. The header shows the group's directory, and a missing-directory notice appears in the header when a terminal is added.
- **Layouts** are saved to the server 600 ms after the last change. On open, the page's in-memory layout is used, else the server's `group.layout`; `sync()` then adds and removes panels to match the sessions.
- **Group order:** drag groups in the sidebar, with a drop line above or below. Saved with `PUT /api/groups/order`.
- **"Opened elsewhere":** on `{t:'taken'}` or close code 4001, the terminal shows an overlay with **Take over**, which resets the terminal and reconnects.
- Optimistic rename and reorder bump the load counter, so a poll already in flight can't undo them.

**Checked** on the copy (port 8792):
- titles change on their own: `bash` → `vim`
- the close modal for vim; an idle window closes without a modal
- window rename (double-click) and group rename (sidebar and header)
- a floating layout comes back after a reload
- reordering by drag (simulated drag events) is saved
- the directory dialog's error, then saving
- the delete modal with running and idle windows
- a second browser tab took the sessions, the first showed "Opened elsewhere", and Take over reconnected with working input
- `pnpm test` and `pnpm build` pass

**Fixed along the way:** Dockview's floating windows (z-index 999) covered the sidebar's dropdown menu. `.wt-dock { isolation: isolate }` keeps Dockview's z-indexes inside the dock.

**Small gaps left**
- After renaming a window, keyboard focus doesn't go back to its terminal; click the terminal. Fix it with the leader-key work in phase 7.
- Each terminal shows its own takeover overlay. One app-wide "Opened elsewhere" banner could replace them later.
- The shadcn CLI again wrote `from "cn"` and installed `cn` when adding `dialog` and `label`. Fixed as before.

### Notes for phase 5
- Settings store (server only): `~/.config/web-tmux/settings.json`, or `$XDG_CONFIG_HOME`, with a test override env like `WEB_TMUX_CONFIG_DIR`.
- Contents now: default start directory, then font size, cursor style, scrollback and shell. Later phases add the theme (6), memory threshold (6a), leader and bindings (7), and hook choices (9). Validate each key, keep unknown keys out, and write atomically.
- Start directory order becomes: group directory, then the Settings default, then `~` (`startDir()` in `termux.js`).
- Terminal options apply to new terminals. Scrollback maps to tmux `history-limit`, and shell to the command `new-session` runs. Font size and cursor style are client-side xterm options, so expose them in `/api/state` or `/api/settings` for the terminal pane to read.

### Phase 5 results (2026-11-29)

**Built** (`src/lib/settings.js`)
- **File:** `~/.config/web-tmux/settings.json`, or `$XDG_CONFIG_HOME/web-tmux/`, or `$WEB_TMUX_CONFIG_DIR` (which tests use). Mode 0600, written atomically.
- **Contents:** only values that differ from the defaults are written, so changed defaults reach existing installs.
- **Keys and defaults:**
  - `theme` (`dark` or `light`), `startDir` (null), `shell` (null, meaning `$SHELL`)
  - `fontSize` (13, range 8–32), `cursorStyle` (`block`, `bar` or `underline`), `cursorBlink` (true)
  - `scrollback` (2000, range 100–100000)
- **Validation:** paths must be absolute, or start with `~/` for `startDir`. They must exist, and the shell must be executable.
- **Updates:** unknown keys give 400. An update is all or nothing, and `null` resets a key to its default.
- **Unreadable file:** it is moved aside to `settings.json.bad-<time>`, and the defaults apply.
- **API:** `GET /api/settings` returns `{settings, defaults}`. `PATCH /api/settings` takes a partial object and returns the same shape, or 400 `{error, key}`. `/api/state` also carries `settings` for the client.
- **Applied to new terminals:**
  - Start directory order: group directory, then `settings.startDir`, then `~`. Each missing one is named in the notice.
  - Shell: `settings.shell`, else `$SHELL`.
  - Scrollback becomes tmux `history-limit`.
- **Applied in the browser:** font size, cursor style and blink are applied when a terminal opens, and live to open terminals; a new font size waits for the font to load, then refits.

**Bug fixed:** tmux reads `history-limit` only when a pane is created. The old code set it on the session after `new-session`, so it never applied. Now one tmux call does `start-server ; set-option -g history-limit N ; new-session …`.

**Checked:**
- `pnpm test` adds a settings run (port 8795) covering:
  - defaults, and 11 invalid updates, with no partial update
  - a saved file, and new terminals getting the Settings start directory, scrollback 5000 and shell
  - the group directory winning over the Settings default, and a missing group directory falling back with a notice
  - `null` resetting a key, persistence across a restart, and an unreadable file being moved aside
- In the browser, changing `fontSize` to 20 through the API resized an open terminal live.
- `pnpm build` passes, and nothing was written to `~/.config`.

### Notes for phase 6
- **Settings page:** open it from a sidebar "Settings" entry at the bottom, as a full page in the main area, not a modal. Sections are Appearance (theme), Terminal (start directory, font size, cursor style and blink, scrollback, shell), and the later sections as they arrive. Save each field on change with `PATCH /api/settings`, and show the server's `error` next to the field named by `key`.
- **Light theme:** add a `[data-theme="light"]` token set in `globals.css` that covers every token, including `--term-*`. Set `data-theme` on `<html>` from `settings.theme`.
  - Read the terminal theme again when the theme changes (`terminalTheme()` and `term.options.theme`).
  - The Dockview mapping already uses tokens; `.dockview-theme-abyss-spaced` sets `color-scheme: dark` itself, and `.wt-dock` overrides it with `inherit`.
  - Avoid a flash of the wrong theme on load. The layout is server-rendered with `data-theme="dark"`, so either render the setting on the server or accept a quick switch.

### Phase 6 results (2026-11-29)

**Built**
- **Settings entry:** at the bottom of the sidebar (`SidebarFooter`); it is a tooltip icon when the sidebar is collapsed. It opens `src/components/settings-page.js` in the main area. Picking a group goes back to the terminals.
- **Terminals stay mounted while Settings is open.** They are hidden, not unmounted, so they don't reconnect.
- **Sections and fields:**
  - Appearance: theme cards for Dark and Light, each a live preview drawn with that theme's own tokens.
  - Terminal: start directory, shell, font size (stepper), cursor style (segmented) with a blink switch, and scrollback.
- **Saving:** each field saves on change, or on Enter or blur for text and numbers. The server's error shows under the field, and a refused draft stays in the field until it's fixed or Esc is pressed. "Reset" appears next to a label when the value differs from the default.
- **Light theme:** a full `[data-theme="light"]` token set, including `--term-*` and a new `--shadow-float` token (the floating-window shadow is themed too).
- **Theme switching:**
  - The layout renders `data-theme` from the settings file on the server (`readTheme()`, `dynamic = 'force-dynamic'`, so `/` is now rendered per request). The first paint has the right theme.
  - The client updates `<html data-theme>` when `settings.theme` changes.
  - Terminals read the new `--term-*` tokens on the next frame. The app's effect runs after the terminals' effects, hence the delay.

**Checked** on the copy:
- the page renders in both themes
- switching to Light recolored the app; after a reload the server sent `<html data-theme="light">`, and the terminals were light
- switching back to Dark recolored open terminals live, with no reconnect
- the start directory error appears inline
- `pnpm test` and `pnpm build` pass

**Fixed along the way:** number inputs had browser spinners clipping the value; they're hidden now, and steppers do that job.

### Notes for phase 6a
- **Machine memory:** Linux `/proc/meminfo`, usage `(MemTotal - MemAvailable) / MemTotal`, plus swap. macOS needs its own reading (`vm_stat` plus `sysctl hw.memsize`); it can't be tested here, so guard it and report it as unsupported if it fails.
- **Per group:** walk the process tree under each pane pid, reusing `processTable()` from the running check, but with `pid, ppid, rss`.
  - Use PSS from `/proc/<pid>/smaps_rollup` (Linux) so shared pages aren't counted twice, falling back to RSS.
  - CPU is the change in `utime+stime` from `/proc/<pid>/stat` between readings, divided by elapsed time × cores.
- **Refresh:** every 5 s on the server, cached. Add a `usage` field to `/api/state`, or a separate `GET /api/usage`.
- **Threshold:** add `memoryThreshold` to settings (default 90, range 50–99).
- **Test:** a busy process (`yes > /dev/null` for a few seconds) shows up in its group's CPU, and machine memory matches `free` within a few percent.

### Phase 6a results (2026-11-29)

**Built** (`src/lib/usage.js`)
- **Machine memory:** `/proc/meminfo`, with used = `MemTotal - MemAvailable`, the percent of total, and swap used and total.
- **Per terminal and per group:**
  - The process tree under each pane pid comes from `/proc/*/stat`.
  - Memory is PSS from `/proc/<pid>/smaps_rollup`, falling back to `VmRSS`.
  - CPU is the change in `utime+stime` between samples ÷ `CLK_TCK` ÷ elapsed time ÷ cores, so 100% means every core is busy. A process started since the last sample counts all of its CPU time.
  - CPU is `null` until there are two samples.
  - Processes that detach from the terminal (daemons, containers) are not counted, as the plan says.
- **Sampling:** every 5 s, or `WEB_TMUX_USAGE_MS` (tests use 1000), into a cache. Requests only read the cache.
- **Output:** `GET /api/usage`, and `usage` in `/api/state`:
  - `{at, intervalMs, cores, machine: {total, used, available, swapTotal, swapUsed, percent}, groups: {id: {mem, memPercent, cpu}}, sessions: {id: {mem, memPercent, cpu}}}`
  - bytes and percents with one decimal
- **Setting:** `memoryThreshold` (default 90, range 50–99).
- **macOS:** falls back to `os.totalmem`/`freemem` and `ps -o rss,%cpu`, marked `approximate`. Untested.

**Checked**
- Here, the reading and `free` agree exactly: 81.2% (12.37 GB of 15.23 GB, plus 6.5 GB of swap in use). The owner's machine really is that full.
- `pnpm test` adds a usage run (port 8796, 1 s samples):
  - total memory equals `free -b`, and the percent is within 3 points
  - `yes > /dev/null` in one group's terminal raises that group's CPU above half a core's share
  - an idle group stays under a quarter of that, and memory and the per-terminal breakdown are present
- `pnpm build` passes.

### Notes for phase 6b
- **Data:** `/api/state` already carries `usage` and `settings.memoryThreshold`, and the client polls it every 3 s (samples are every 5 s), so no new endpoint is needed.
- **Memory indicator:** in the sidebar footer above Settings, showing a percent and a progress bar.
  - The whole block turns red, with a warning icon, when `machine.percent > memoryThreshold`.
  - Hovering shows used and total GB, and swap.
  - It stays visible when the sidebar is collapsed (show a compact percent, or a small vertical bar).
- **Per group:** small text under each group name, `mem 10% · cpu 4%`, hidden when collapsed. Hovering shows the per-terminal breakdown in GB. Show `cpu –` while it is `null`.
- **Settings:** add "Memory alert" under a General section, using a stepper or number input from 50 to 99.

### Phase 6b results (2026-11-29)

**Built** (`src/components/usage-display.js`)
- **`MemoryIndicator`** sits in the sidebar footer above Settings:
  - It shows "Memory", a percent and a bar.
  - Above `memoryThreshold`, the whole block turns red and shows a warning icon.
  - Hovering shows used and total, swap, and the alert level.
  - Collapsed, it becomes a compact block with the percent and a thin bar, still red when over.
  - It has `role="meter"` with the value set.
- **`GroupUsage`** puts `mem 3.2% · cpu 8.3%` under each group name.
  - Values under 10% keep one decimal, so idle groups don't read as 0. `cpu –` shows until there are two samples.
  - Hovering lists each terminal's memory (MB or GB) and CPU.
  - It is hidden when the sidebar is collapsed.
- **Settings → General → "Memory alert"**, a stepper from 50 to 99%.
- Updates arrive with the existing 3 s poll, with no reload.

**Checked** on the copy:
- the indicator showed 86% (the machine really is that full)
- setting the alert to 80% via the API turned it red, with the icon, within one poll
- `yes > /dev/null` showed `cpu 8.3%` on its group (one of 12 cores), and the hover listed `yes` and `claude`
- collapsed mode kept a compact red indicator
- the Settings row is present
- `pnpm test` and `pnpm build` pass

### Notes for phase 7 (leader key)
- **Owner checks still open (phase 0, section 10):** `Ctrl+;` with real keypresses in Chrome, and a non-US layout. Build it anyway, but keep the leader configurable, as planned.
- **Where to catch keys:** `term.attachCustomKeyEventHandler` in `terminal-pane.js` sees keys before xterm sends them. Returning `false` keeps a key from the terminal. Also add a window `keydown` listener (capture phase) for when focus is outside a terminal (sidebar, empty state). One shared module, `src/lib/keys.js`, should own the state machine (idle → leader → idle), so both paths use it.
- **Matching:** match the leader on `event.code` (physical key) and the following key on `event.key`. That makes `h j k l` follow the layout's letters and `H J K L` include Shift. Treat `Ctrl+<key>` after the leader as the same command. Pressing the leader twice sends it on to the terminal (for `Ctrl+;`, there is no standard control byte, so just pass the key through).
- **Actions:** focus left/down/up/right, move window, jump to group 1–9, new terminal, split right/below, close (same running check), maximize, palette (phase 8; stub for now).
  - Use the Dockview API for focus moves: find the nearest group in a direction using `group.element.getBoundingClientRect()`, then `panel.api.setActive()`.
  - Move: `panel.api.moveTo({ group, position })`.
- **Settings:** `leader` (default `Ctrl+Semicolon`), `bindings` (`{action: key}`), and `focusRepeat` (default on, about 600 ms). Validate: no duplicate keys, and only known actions.
- **Phase 7 has no waiting badge;** that comes in phase 8. Keep a small `data-leader` attribute on `<html>` so phase 8 can show it, and so tests can check it.
- **Tests:** unit-test the state machine (`src/lib/keys.js`) under node with fake events: leader then `l`, leader then `Ctrl+l`, leader twice, timeout, Esc, unknown key. Then check in the browser that typing in vim (in the copy) is unaffected.

### Phase 7 results (2026-11-29)

**Built**
- **`src/lib/key-defaults.js`** (CommonJS, shared with the server):
  - the action list with default keys and labels
  - `parseLeader("Ctrl+Semicolon")`: modifiers plus a `KeyboardEvent.code`; Ctrl, Alt or Meta is required
  - `checkBindings()`: known actions, single keys, no duplicates after merging with the defaults; keys equal to their default are not stored
- **`src/lib/keys.mjs`**, the state machine (idle → leader → idle, with a repeat state for focus moves):
  - The leader is matched on `code`, the next key on `key`, so Ctrl held on the second key counts the same.
  - Modifier-only keydowns wait.
  - The leader twice passes the second one on; Esc and unknown keys cancel and type nothing.
  - The timeout is 1 s; repeat lasts 600 ms (`leader l l`).
  - During IME composition it never intercepts.
  - Named `.mjs` so Node doesn't warn about module type when tests import it.
- **One key listener** on `window` in the capture phase (`terminal-app.js`). It sees keys before xterm's textarea. For the leader and the key after it, it calls `preventDefault()` and `stopImmediatePropagation()`; every other key reaches the terminal untouched. It works whatever has focus.
- **`<html data-leader="leader|repeat">`** while waiting, for phase 8's badge.
- **Actions** (`src/lib/dock-nav.js`):
  - Focus by direction picks the nearest visible group by screen position, then `setActive()`, which focuses its terminal.
  - Move puts the window beside its neighbor in that direction, or at that edge of the layout.
  - `1`–`9` jump to a group; `c`, `v` and `s` add a terminal as a tab, to the right, or below (through `placementRef`).
  - `q` closes with the same running check, `z` maximizes or restores, and `:` does nothing until phase 8.
  - Actions are wrapped in try/catch, so a stale dock can't break typing.
- **Settings:**
  - `leader` (default `Ctrl+Semicolon`).
  - `bindings` (overrides only). A PATCH replaces the whole override map.
  - `focusRepeat` (default true).

**Checked**
- In Chrome on the copy, with automated keypresses (these skip browser shortcuts and the input method, so this checks the app logic; the real-keypress check of `Ctrl+;` is still the owner's phase 0 item):
  - `l`/`h` moved focus and keyboard focus between windows; `s` split below; `k` focused up
  - `2`/`1` switched groups; `z` maximized and restored; `c` added a tab; `L` moved the window right
  - an unknown key (`x`) and Esc after the leader typed nothing
  - in vim insert mode, `hjkl HJKL :q;` typed through untouched, and Ctrl+W reached vim
- `pnpm test` unit-tests the state machine (repeat, Ctrl held, Shift for moves, digits, palette, leader twice, Esc, unknown key, timeout, custom leader and bindings, repeat off, IME) and the leader and bindings validation, through the settings API too.
- `pnpm build` passes.

### Notes for phase 8
- **Command palette** (`:` after the leader): use shadcn `command` (cmdk) in a dialog. List groups, every window (`group › title`) and actions (new group, new terminal, Settings, the theme, toggling the sidebar). Lists accept Ctrl+J and Ctrl+K. Wire the `palette` action in `actionsRef`.
- **Waiting badge:** read `document.documentElement.dataset.leader`, or better, add a small React state through `onState`. Show a bottom-right pill such as "Ctrl+; …" while waiting, with a different look in repeat.
- **Shortcut editor** in Settings: change the leader by recording a combination (convert `KeyboardEvent` to `Ctrl+Semicolon` format), and one row per action, each recording one key. Warn on duplicates before saving; the server refuses them too. Offer reset per action and reset all, plus the focus-repeat switch.
  - While recording, the leader listener must not react. Check `e.target.closest('[data-key-recorder]')`, or pause it through a ref.
- **First-run screen:** when there are no groups, a "Create your first group" panel. Hook install joins it in phase 10.

### Phase 8 results (2026-11-29)

**Built**
- **Command palette** (`src/components/command-palette.js`, shadcn `command`/cmdk):
  - It opens with the leader then `:`.
  - Groups: select one to switch to it.
  - Windows: listed as `group › title`; picking one switches groups and activates that window once its dock is ready (`pendingFocus`).
  - Actions: new group, new terminal, split right or below, maximize, close, switch theme, Settings, toggle sidebar. Each shows its leader shortcut and has search keywords (for example "split").
  - Ctrl+J and Ctrl+K move through the list (cmdk's vim bindings).
- **Waiting badge:** a bottom-right pill (`Ctrl+; …`, or "h j k l to keep moving" in repeat). It sets `pointer-events-none` and never takes focus.
- **Shortcut editor** (`src/components/shortcut-editor.js`, Settings → Shortcuts):
  - Record a new leader; it must include Ctrl, Alt or Meta, otherwise a warning explains why.
  - The focus-repeat switch.
  - A chip per action: click it, then press a key. Esc cancels.
  - Duplicates are refused before saving, naming the action that has the key.
  - Reset per action, and "Reset all".
  - Chips carry `data-key-recorder`, and the leader listener ignores keys aimed at them.
- **`leaderLabel()` and `leaderFromEvent()`** in `key-defaults.js`.
- **First-run screen** when there are no groups: name and optional start directory, plus a short leader-key hint. Server errors show in the form.
- shadcn `command` asked to overwrite `dialog` and hung on the prompt; `--overwrite` was used, and the `cn` import fixed again.

**Checked** on the copy:
- the first-run form created `api-refactor` with its terminal in `/tmp`
- the badge appeared after the leader
- the palette opened with the leader then `:`. The test dispatched the real `:` key, because the automation's Shift+`;` doesn't produce `:`.
- "split" found both split actions, and Ctrl+J then Enter added a terminal below
- rebinding focus right to `n` was saved; recording `j` for focus left showed "already used by Focus window below" and saved nothing
- recording Alt+A saved `Alt+KeyA` (shown as `Alt+A`), and resetting returned to the defaults
- `pnpm test` and `pnpm build` pass

### Notes for phase 9 (agent hooks)
- **Risk:** this phase writes to the owner's real `~/.claude/settings.json` and Cursor's hooks file. Develop and test only against temp HOME or config directories (`WEB_TMUX_CLAUDE_SETTINGS`, `WEB_TMUX_CURSOR_HOOKS` overrides). Never install into the real files from tests or during development; the owner does that from the UI in phase 10.
- Follow section 5: a web-tmux-owned script in `~/.local/share/web-tmux/` that always exits 0, prints nothing, exits at once unless the pane belongs to web-tmux's socket, and times out quickly. Settings entries guard with `[ -x … ]`. Touch only web-tmux entries, keep a backup, refuse files that can't be parsed, and offer a preview before installing.
- Auto-update at start only rewrites files that already contain web-tmux entries.
- Status comes from `@wt_state` set per pane; the server reads it in the 2 s poll (`list-panes -F '#{@wt_state}'`).

### Phase 9 results (2026-11-29)

**Nothing was installed into the owner's real files.** `~/.claude/settings.json` and `~/.cursor/hooks.json` kept their modification times, and `~/.local/share/web-tmux` was not created. Every test and copy server ran with `WEB_TMUX_CLAUDE_SETTINGS`, `WEB_TMUX_CURSOR_HOOKS` and `WEB_TMUX_DATA_DIR` pointing at temp directories. `test/check.js` sets them at the top. Keep doing this in phase 10: Install on a copy without them would write the real files.

**Built** (`src/lib/hooks.js`)
- **Script** `~/.local/share/web-tmux/hook.sh` (POSIX sh, no jq), written by temp file and rename:
  - It always exits 0, prints nothing, and drains stdin.
  - It does nothing unless `$TMUX` names `web-tmux-<uid>-*.sock`, or the legacy `web-termux-<uid>-*.sock`.
  - Without `TMUX_PANE`, it walks up to 8 parent processes and checks up to 4 web-tmux sockets.
  - tmux calls are wrapped in `timeout 2` where that exists.
  - It sets the pane options `@wt_state`, `@wt_agent` and `@wt_at` (epoch seconds).
  - JSON keys are matched as `"key":`, so text inside string values can't fool it.
- **Mapping**, as in section 5:
  - Claude events carrying `cursor_version` are ignored.
  - Claude `Stop` with a non-empty `background_tasks` stays working.
  - Cursor `stop` aborted then error within 2 s goes to idle (`@wt_aborted`).
- **Entries:**
  - Claude: `UserPromptSubmit`, `PostToolUse`, `PermissionRequest`, `Stop`, `StopFailure`, `SessionEnd`, each as `{matcher:"*", hooks:[{type:"command", command, timeout:5}]}`.
  - Cursor: `beforeSubmitPrompt`, `stop`, `sessionEnd`, each as `{command, timeout:5}`.
  - The command is `[ -x '<script>' ] && '<script>' <agent> <event> >/dev/null 2>&1; exit 0 # web-tmux-hook`. Entries are found by the `# web-tmux-hook` marker.
- **File edits:**
  - Only marker entries change, and install is "remove ours, then add" (idempotent).
  - Remove drops only groups and event keys that it emptied.
  - Unparseable files get 409 and are left byte for byte.
  - Edits write through symlinks, keep the file mode, re-read just before writing, keep 3 timestamped backups (`*.web-tmux-backup-*`), and end with a trailing newline.
- **Auto-update at boot:** only where marker entries already exist, and only when the content changes. It logs `updated hooks for …`.
- **Server:**
  - The 2 s `list-panes` poll reads `@wt_state/@wt_agent/@wt_at`, and each session in `/api/state` has `status: {state, agent, at}`, where state is `idle`, `working`, `needs`, `done` or `error`.
  - `POST /api/sessions/:id/ack` turns Done or Error into Idle.
  - Interrupt fallback: an input frame that is exactly Esc, or contains Ctrl+C, in a working window sets Idle.
- **API:**
  - `GET /api/hooks` returns `{agents: [{agent, label, file, exists, error, installed, script, scriptReady, lastEvent}]}`.
  - `GET /api/hooks/:agent/preview?action=install|remove` returns `{before, after}`.
  - `POST /api/hooks/:agent/install|remove`.

**Bug fixed (it predates this phase):** a Ctrl+C sent right after a terminal connected reached the `tmux attach` client before tmux put its terminal in raw mode. It became SIGINT, killed the attach client, and the app showed the live session as exited. Now, if the attach client exits while the session still exists, the server reattaches (up to 3 times).

**Checked**
- `pnpm test`:
  - **The script, run directly:** every mapping, a Stop with running tasks, a quote inside text, `cursor_version`, Cursor aborted then error, a foreign socket untouched and quick, no `TMUX` exiting 0, the legacy socket, and finding the pane without `TMUX_PANE`.
  - **Install and remove through the API on temp files:**
    - a preview writes nothing
    - the user's own Claude and Cursor hooks and keys are kept; the mode is kept; a backup is written; install is idempotent; the symlink stays a symlink
    - invalid JSON is refused unchanged; remove leaves exactly the user's original entries
    - auto-update rewrote a stale entry and didn't touch a file without entries
  - **Status in `/api/state`:** ack, Ctrl+C moving Working to Idle (and the session surviving the early Ctrl+C), and the last event per agent.
- **End to end:**
  - `claude --settings <temp> --model haiku -p …` in a web-tmux terminal moved it to `done`, agent `claude`.
  - `cursor-agent -p … --trust` in a scratch folder with project hooks moved it to `idle`, agent `cursor` (only `sessionEnd` fires in print mode).
  - `--trust` may have recorded the scratch folder as trusted in Cursor's config.
- `pnpm build` passes.

### Notes for phase 10
- **Hook cards** in Settings ("Agent hooks"), one per agent:
  - file path, installed or not, a parse error if any, and the last event time
  - Install and Remove buttons that open a preview modal (before and after, or a diff) on first install and on remove
  - text saying that agents already running pick up hooks only after they restart, and that hooks run for every Claude or Cursor session on the machine but act only inside web-tmux windows
- **Indicators:**
  - Window tab: Done is a red dot, Needs you an amber pulsing dot, Error a warning icon, Working a small spinner, Idle nothing.
  - Sidebar group: the most urgent state across its windows, in the order Needs you, Error, Done, Working.
- **Clearing:**
  - While the page is visible, POST `ack` when a Done or Error window is focused. Don't raise Done or Error for the focused window while the page is visible; ack right away instead.
  - While the page is hidden, keep them, and clear the focused one on return.
- **First-run screen:** add an optional "Install hooks" step.
- **Polling:** `/api/state` every 3 s is fine for status. Consider 1 s while any window is working.

### Phase 10 results (2026-11-29)

**Built**
- **`src/components/status-indicator.js`:**
  - Done is a red dot, Needs you an amber pulsing dot (`animate-ping`), Error an amber warning icon, Working a small spinner, Idle nothing.
  - Each has an accessible label.
  - `mostUrgent()` orders them Needs you, Error, Done, Working.
- **Window tabs** show their window's state before the title. **Sidebar groups** show the most urgent state beside the count; collapsed, it sits on the group's initial.
- **Clearing** (`terminal-app.js`):
  - The focused window is the active panel of the group on screen, tracked with `onDidActivePanelChange`.
  - While the page is visible and the terminals view is open, a Done or Error on the focused window is acked at once, optimistically. So it is never raised for the window you're looking at, and switching to a window clears it.
  - While the page is hidden nothing is acked; coming back clears the focused one.
  - Needs you is left to the agent.
- **Polling** is every 1.2 s while any window is Working or Needs you, otherwise every 3 s, and only while the page is visible.
- **Settings → Agent hooks** (`src/components/hook-cards.js`), a card per agent:
  - file path, Installed badge, parse error, and the last event time or "No events yet. Agents already running pick up hooks after they restart."
  - Install… and Remove… open a preview dialog with a line diff (LCS) against the current file in the layout web-tmux writes. The preview API now returns `normalized` and `reformatted`, so a one-line file doesn't show as wholly changed; the dialog notes when indentation changes.
  - The section text says hooks run for every Claude Code or Cursor session but only act inside web-tmux windows.
- **First-run screen:** an optional "Set up hooks" button that opens Settings.

**Checked** on the copy, with all hook paths in temp dirs:
- the cards showed both agents, and Install… previewed only real additions with the user's own `Stop` hook kept; confirming installed it (backup written, user hook and `model` kept)
- states set through the script showed as a spinner on the working tab and its group, a red dot on web-ui, and an amber dot on infra
- the focused window's Error cleared at once
- switching to web-ui cleared its Done; Needs you stayed
- with the page made hidden (`document.hidden` overridden), Done stayed, then cleared on return
- collapsed sidebar dots
- `pnpm test` and `pnpm build` pass; the owner's real hook files and `~/.local/share` are unchanged

### Notes for phase 11 (GitHub)
- Use the `gh` and `git` CLIs (section 6). Check `gh --version` and `gh auth status` and report missing or signed out clearly.
- Repos are what the owner adds in Settings: `repos: [{ repo: "owner/name", dir: "/abs/path" }]`. Validate the dir exists and is a git work tree whose remote matches if possible (`git -C dir remote get-url origin`).
- `GET /api/github/:owner/:repo/issues?search=` → `gh issue list -R owner/repo --state open --json number,title,labels,updatedAt,url --limit 100 [--search q]`, with a timeout. Never pass user input through a shell (spawn with an args array).
- `POST /api/github/issue-group` `{repo, number}`: name `#123 title` cut to 40 characters, dir from the repo setting. If a group for that issue exists (store `issue: {repo, number}` on the group), return it instead.
- Test with a fake `gh` script on PATH in tests, so no network or account is used.

### Phase 11 results (2026-11-29)

**Built** (`src/lib/github.js`)
- **`gh` calls** use `execFile` with an argument array (never a shell), `GH_PROMPT_DISABLED=1`, a 15 s timeout and a 4 MB output cap. They are asynchronous, so the server isn't blocked.
- **`GET /api/github/status`** returns `{installed, signedIn, user, version}`, with a clear message when `gh` is missing ("install it from https://cli.github.com…") or signed out ("run gh auth login…").
- **Setting `repos`:** `[{repo: 'owner/name', dir}]`, up to 50. `https://github.com/owner/name(.git)` is accepted and normalized. The directory must be absolute or start with `~/`, and must exist. A repo listed twice (in any letter case) is refused.
- **`GET /api/github/issues?repo=&search=`:** only for configured repos (404 otherwise). It runs `gh issue list --state open --limit 100 --json number,title,labels,updatedAt,url,author [--search q]` and returns `{repo, issues: [{number, title, url, updatedAt, author, labels: [{name, color}]}]}`. gh errors come back as 502 with gh's first line.
- **`POST /api/github/issue-group {repo, number}`:**
  - Looks up the title with `gh issue view`.
  - Creates a group named `#N title` (cut with `…` to 40 characters) with the repo's directory as start directory, so its first terminal opens there.
  - Stores `issue: {repo, number, url}` on the group, which persists and shows in `/api/state`.
  - If the issue already has a group, returns it (`existing: true`) instead.

**Checked**
- `pnpm test` (port 8799, a fake `gh` first on PATH):
  - status reports the user, and a missing `gh` gives the install message
  - repo validation, including the URL form
  - an issue list whose search text holds shell metacharacters reached `gh` as one argument, and no file was created
  - an unconfigured repo returns 404
  - an issue group was created with a name of 40 characters or fewer, the right directory and a terminal in the repo directory; a second request returned the same group
- A read-only real `gh` call on a public repo (`cli/cli`) confirmed the JSON fields `number, title, labels[], updatedAt, url, author{login}`.
- `pnpm build` passes.

### Notes for phase 12 (GitHub page)
- A sidebar entry "GitHub" above Settings opens a page in the main area, like Settings. Terminals stay mounted and hidden.
- If `gh` is missing or signed out, show the message from `/api/github/status`.
- If no repos are configured, show an empty state that links to Settings → Repositories. Add that section to Settings: a list of repo and directory rows with add, remove and save, showing the server's errors.
- Repo picker (tabs or a select). Search box (debounced, about 300 ms). Issue rows with number, title, labels (GitHub colors), author and updated time, and an "Open on GitHub" link.
- "Work on this" calls `issue-group`, switches to the group, and shows "already has a group" when `existing` is set. Mark issues that already have a group (match `group.issue`).
- Add a palette action "GitHub issues".

### Phase 12 results (2026-11-29)

**Built**
- **Sidebar footer:** Memory, then GitHub, then Settings (as section 3 specifies). GitHub uses lucide's `FolderGit2`, because lucide-react 1.x has no brand icons.
- **`src/components/github-page.js`**, opened in the main area like Settings, with terminals mounted and hidden:
  - When `gh` is missing or signed out, it shows the server's message.
  - With no repositories, an empty state with "Add a repository" opens Settings scrolled to Repositories.
  - With more than one repo, a repo switcher; a search box (300 ms debounce, stale responses dropped).
  - Issue rows show number, title, labels in their GitHub colors, author, updated time, an "Open on GitHub" link (new tab, `noopener`), and "Work on this", or "Open group" when the issue already has one.
  - "Work on this" creates the group and switches to it; an existing group is opened with a note.
- **Settings → Repositories** (`src/components/repo-editor.js`): rows of repository and local folder, add and remove, and "Save repositories", which appears only when something changed. The server's error (for example "acme/web-tmux: directory not found") shows below.
- **Palette** action "GitHub issues".

**Fixed along the way:** the repo editor reset its rows on every 3 s poll, which hands over a new `repos` array each time, so typing was wiped. It now resets only when the saved list really changes.

**Checked** on the copy, with a fake `gh` (two issues) and temp paths:
- the empty state, then "Add a repository" landing on the Settings section
- a missing folder showed the error, and the draft survived a poll
- saving with a real folder worked
- the issue list showed labels, authors and times
- "Work on this" created `#42 Leader key does no…` with its terminal in the repo folder, and the row then showed "Open group", which switched to it
- `pnpm test` and `pnpm build` pass

### Notes for phase 13 (release)
- **README:** what it is (screenshot), requirements (Node 22, pnpm, tmux 3.x, optional `gh`, Claude Code or Cursor for status), install and run (`pnpm install`, `pnpm build`, `pnpm start`, or `pnpm dev`), localhost only, the leader key and defaults, where files live (state, settings, hook script), and what hooks change in the agents' files and how to remove them.
- **Security notes:** localhost binding, cookie token and Origin checks, the hook script's guarantees, and that GitHub calls use the owner's `gh` session.
- **License check:** list the dependency licenses (`pnpm licenses list`). Choose the project license with the owner; `package.json` says ISC today. Ask before changing it.
- **Screenshots:** take them from a copy server with demo groups, saved under `docs/`.
- Mention the open phase 0 keyboard checks (`Ctrl+;` on other systems, `Ctrl+W`) as known issues.

### Phase 13 results (2026-11-29)

**Built**
- **`README.md`:** what it is; features; requirements (Linux tested, macOS untested; Node 22, pnpm 9+, tmux 3.2+; optional `gh`, Claude Code and Cursor); install and run; development and the test-suite caveat; usage with the leader key table; agent hooks (what changes, what doesn't, what the script does, removing); file locations; security; known issues; licenses.
- **Screenshots** in `docs/screenshots/`: `workspace.jpg`, `palette.jpg` and `github-light.jpg`. They were taken from a production build on a copy, with demo groups, a neutral shell prompt (no user or host name), a fake `gh` and temp state.
- **License check** (`pnpm licenses list --prod`): MIT, Apache-2.0, ISC, BSD-3-Clause and 0BSD, plus:
  - JetBrains Mono: OFL-1.1, bundled as an npm font package
  - caniuse-lite: CC-BY-4.0, build-time data
  - `@img/sharp-libvips-linux-x64`: LGPL-3.0-or-later, a prebuilt binary that Next's optional `sharp` pulls in; not bundled into the app

  None blocks open sourcing.
- **Project license:** not chosen. `package.json` still says ISC, and the README says "Not chosen yet". This is the owner's call.

**Fixed along the way:** long group names ran under the status dot and count in the sidebar. The menu button now gets extra right padding when the group menu is there (`group-has-data-[sidebar=menu-action]/menu-item:pr-16`).

**Checked:** a fresh copy without `node_modules` or `.next`, following the README (`pnpm install`, `pnpm build`, `PORT=8794 pnpm start`, with XDG dirs pointed at temp): the page returned 200, creating a group gave a terminal that echoed commands, and state went to the XDG state dir. `pnpm test` and `pnpm build` pass.

### Notes for phase 14 (key hint popup)
- After the leader, a popup in the bottom right lists the current bindings (read from settings and defaults, so custom keys show), grouped like the table in section 4.
- It replaces the waiting badge, opens as soon as the leader is pressed, and stays until a key or Esc. The 1 s timeout doesn't apply while it is shown: pass a config flag to `createLeader`, such as `timeout: false`.
- It sets `pointer-events-none`, takes no focus, and doesn't resize the terminals.
- Setting `keyHints` (default on): off brings back the badge and timeout. Put it in Settings → Shortcuts.
- In repeat mode, show a small "h j k l" hint or keep the badge.

### Phase 14 results (2026-11-29)

**Built**
- **`src/components/key-hints.js`:** after the leader, a bottom-right popup lists the keys, built from the current bindings so custom keys show. Rows: `h j k l` move focus, `H J K L` move window, `1-9` jump to group (listed one by one if rebound), `c` new terminal, `v / s` split, `q` close, `z` maximize, `:` palette. Plus the leader itself and "Esc to cancel". It sets `pointer-events-none` and `role="status"`, takes no focus, and doesn't change the layout.
- **The leader has no timeout while the popup is shown** (`createLeader` config `timeout: false`). It stays until a key or Esc.
- **Setting `keyHints`** (default on), with a switch in Settings → Shortcuts. Off brings back the small badge and the 1 s timeout. Repeat mode keeps the small "h j k l to keep moving" badge.

**Checked** on the copy:
- the popup opened after the leader and was still open after 2 s, showing a custom binding (`n` for focus right)
- pressing `n` moved focus and closed it
- with `keyHints` off, the badge showed instead, and the leader timed out after about 1 s
- `pnpm test` adds the no-timeout case and the `keyHints` setting validation
- `pnpm build` passes

## 11. Where things stand (2026-11-29)

Every phase in section 7 is built, tested and committed on `nextjs-migration`. Left for the owner:
- **Restart the server on :8787** to run the new code. Existing sessions stay on the old socket until a reboot (phase 3).
- **Project license** (phase 13). `package.json` says ISC, and the README says "Not chosen yet".
- **Phase 0 keyboard checks** with real keypresses (section 10): `Ctrl+;`, `Ctrl+W`, and a non-US layout.
- **Agent hooks** are not installed in the real Claude Code and Cursor files; install them from Settings → Agent hooks when wanted.
- **Later ideas** (section 7, "Later"): handoff between agents, notifications and sounds, more themes, PR and repo status, launch presets. Also the small gaps noted in the phase results:
  - focus doesn't return to the terminal after renaming a window
  - one app-wide "Opened elsewhere" banner instead of one per window
  - keeping every group mounted to avoid reattaching on group switch (section 8)
