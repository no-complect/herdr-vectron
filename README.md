# Herdr Vectron

Vectron is a layout for Herdr with dark, boxed panels, a bright vector palette, and three-stage flashes on interaction. The Context panel follows the selected local Codex, Claude Code, Grok Build, or Antigravity CLI session.

![Earlier release preview of Vectron’s startup, focus trail, and live Context panel](docs/vectron-preview.gif)

[Download the full walkthrough (1:38)](docs/vectron-walkthrough.mp4?raw=true) · Recorded with an earlier release using a sample project and simulated agents.

## Install

Give your agent this instruction in Herdr.

> Read ~/.config/herdr-app/AGENTS.md, then add the layout from https://github.com/no-complect/herdr-vectron using RECIPE.md.

For a fresh manual install, copy the files from [layouts](layouts), the [mod folders](mods) containing a `main.js`, and [themes/vectron.json](themes/vectron.json) into their matching directories under `~/.config/herdr-app`. Vectron Navigation and the layout-specific mods are included. Preserve existing files when names collide and merge [keys.json](keys.json) by section. Then select **Vectron** in Herdr or run this command.

    herdr-app do layout.switch '{"name":"vectron"}'

For an existing Vectron installation, back up your configuration and review the updated Vectron files before replacing them. Vectron’s Mod Manager stages and validates packages before installation and includes packaged themes. Tests and README media belong in the source checkout.

The current implementation was developed against Herdr 0.1.21’s mod APIs. Its automated tests pass. Native validation of the new navigation controller is pending in a graphical Herdr session.

## Runtime behavior

- **Context, quota readings and tab restoration** use Python 3. Context reads local agent sessions and labels recorded counts separately from estimates. The usage meter reads recent local Codex quota observations when available, which may represent a previous account.
- **Online quota checks** for Claude, ChatGPT and Copilot are off by default. Click a provider’s “Enable online checks (reads login)” control in the usage meter to allow its login-file reads and authenticated requests. Each provider can be enabled or disabled separately.
- **Files and Changes** use filesystem and Git commands in the selected workspace. The repository browser discovers Git repositories within a folder, reports branch and working-tree status, and can fetch updates across them.
- **Mod Manager** can query GitHub. Each update goes through a package review and staged native validation. The review flags common operations in supported scripts and the presence of compiled helpers. Review the source before approving a package.
- **Browser Notes** uses the optional local browser helper when available.

## Navigation

Vectron Navigation is a standalone modal controller with a navigation bar below the terminals. Ctrl+Space enters or leaves NAV, and Ctrl+[ enters NAV. Use H/J/K/L or arrows to move, Ctrl+H/J/K/L to switch between fields, I or Enter on a terminal to return to typing, and T, W or Shift+S to begin tab, pane or space commands. Navigation settings control the mode and hints. The current layout migrates legacy entry bindings for Vectron and preserves other layouts’ key sections.

Reopen closed tabs with Ctrl+Alt+Shift+T. Vectron captures known agent identities using Herdr terminal metadata and, when available, an exact open session path for the agent process. It restores recognized agents using structured launch arguments. When an exact identity is unavailable, it opens the agent afresh or restores a plain shell. Older raw command snapshots are ignored.

## Controls

In live Context, a growing category flashes over the newly added portion of its segment. In **Since compact**, a recorded Codex or Claude compaction can shrink the captured-text bar. The previous extent fades out as the panel shows the estimates before and after.

| Control | Action |
| --- | --- |
| ⌘P | Find a tab, space, or agent |
| ⌘⇧P | Search commands |
| ⌘1–9 and Ctrl+1–9 | Select a space or agent |
| Alt+Enter and Alt+Shift+Enter | Split right or down. A beam draws along the corresponding edge of the new pane header. |
| Shift+F2 or right-click a space → Rename | Rename a space |
| **+** in the tab bar | Start an agent. Type to filter the list. |
| Top-right usage meter | See quota usage. The meter flashes when a live value changes. Click for reset details and online-check permissions. |
| Agents header → branch icon or ⌘⇧P → Agent map | See parent agents and workers in the current space. Click a node to peek at its terminal. |
| Files, Changes, Context | Select the right-hand panel from the tab bar |
| ⌘⌥F, ⌘⌥C, ⌘⌥X | Toggle Files, Changes, or Context |
| Ctrl+Space | Switch between navigation and typing |
| Ctrl+Alt+Shift+T | Reopen the most recently closed tab |
| ⌘⇧Enter | Expand or restore Changes when its tab or panel has focus |
| Changes → Graph → Select a commit | Trace its ancestry through the loaded history, including both parents of a merge |
| Changes → Graph in a folder containing repositories | Browse repositories, compare branch status, and fetch updates |
| Changes → Select a file → Click a rail mark | Jump to a diff hunk. Click a cluster more than once to cycle through its hunks. |
| Context → Categories | Show the full category legend and filter by category |
| Context → Select an event | Open its preview |
| Context → Count details | See the model, window size, and how the counts were calculated |
| Context → Expand | Open the larger inspector |
| **History** in a focused terminal header | Return to live output. The header pulses when the terminal reaches the bottom. |

The diff rail sweeps once when you open a file. **Preview range** means the rail is scaled to the line range covered by the loaded diff. For new files with a known size, **File range** shows the whole file. **Diff preview clipped** indicates there is more of the diff beyond the preview.

The pane header flashes when a terminal gains focus or its selected agent starts working. The Context panel pulses when its captured counts update. Space renaming and agent filtering use the command palette's typing flash.

In the Agent map, a pulse travels toward a worker when it first needs input. Its outline stays highlighted while it waits. When the worker reports completion, a pulse travels back toward its parent.

Edge Alerts in the top bar pulse when a background agent needs input or finishes. The markers show how many agents are waiting or finished. Click a marker to open the most recently changed agent in that group. The same diamond or check briefly appears next to the destination space name and on the tab and pane header.

Moving between panes or tabs leaves a short, fading trace on the two most recently departed headers within that tab or space. The first time the top bar appears in an app session, the Vectron logo draws itself and sends a short streak across the bar’s left section.

## Development

Run `npm test` with Node.js 22 or later and Python 3.10 or later. The suites in
[mods/test](mods/test) and [themes/test](themes/test) use sample workspaces and
transcripts. Run `npm run test:herdr` with `herdr-app` on your PATH to load every
mod in Herdr's native checker.

Keep imports inside each mod's folder so Herdr can load it independently. Group
related statements with blank lines between steps, and document why a decision
or a compatibility constraint exists.

## Licensing

Vectron’s own code is released under the [MIT License](LICENSE). Third-party copyright, license, and attribution notices are included in [LICENSES](LICENSES) and the corresponding bundled mod directories.
