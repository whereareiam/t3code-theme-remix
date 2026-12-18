# Remix for T3 Code

Remix brings layout ideas from several coding agent apps to [T3 Code](https://github.com/pingdotgg/t3code). It keeps the conversation centered between the open panels and puts the machine, permissions and model on one line below the editor.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/screenshots/dark.png">
  <img alt="Remix in T3 Code with Settled open, expanded subagents, a highlighted pull request and compact Lineage in Thread Details" src=".github/assets/screenshots/light.png">
</picture>

_Captured in T3 Code Beta 0.1.16 with fictional projects, messages, pull requests and agent activity._

- **Sidebar** — blue dots mark completed work, yellow dots request your attention, and a ring shows work in progress. Settled threads open above the disclosure.
- **Conversation** — chevrons identify expandable command groups. A thin guide connects subagents, with their status and elapsed time alongside each title.
- **Thread Details** — pull request titles wrap to three lines. In Lineage, hover over a related session or focus it with the keyboard to see its status or elapsed time.

Open the pull request from Thread Details to see its checks and merge action.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/screenshots/pull-request-dark.png">
  <img width="611" alt="Open pull request with passing checks and the graphite Rebase and merge button" src=".github/assets/screenshots/pull-request-light.png">
</picture>

Remix is a theme for T3 Code desktop and web. It includes dark and light palettes and uses the app's built-in controls.

## Install

Download `remix.json` from [Releases](https://github.com/whereareiam/t3code-theme-remix/releases) or [build it locally](#build-from-source). With the T3 CLI installed, run the following in the directory containing the file.

```sh
t3 theme set ./remix.json
t3 theme show
```

The active theme should read `remix`. Run the same command with a newer file to update. To return to the stock theme, run `t3 theme set t3-code`.

The command changes the theme for the desktop app on that machine and the web app served by that environment. If you connect to a remote server from a desktop app, install Remix on the desktop machine too.

## Recommended settings

Installing Remix leaves your T3 Code preferences unchanged. For a compact layout, open **Settings** and search for the options below. These names match T3 Code Beta 0.1.16.

| Setting                                         | Recommended value | Effect                                                                 |
| ----------------------------------------------- | ----------------- | ---------------------------------------------------------------------- |
| Boring sidebar (group by project)               | On                | Keeps running threads in their project folders.                        |
| Two-line folder rows                            | Off               | Keeps each thread on one line.                                         |
| Working section                                 | Off               | Keeps active threads in the inbox if you switch off project folders.   |
| Chat width                                      | Comfortable       | Limits the width of messages and the composer on large screens.        |
| Tool calls in chat                              | Show all          | Lets you expand command groups and inspect successful calls.           |
| Keep composer context visible in active threads | Off               | Frees up space below the editor after a thread starts.                 |
| Interface font size                             | 16 px             | Keeps the main interface readable while Remix scales down the sidebar. |

Under **Labs**, enable **Boring sidebar** to reveal **Two-line folder rows**. This layout already omits the Working section.

For compact thread cards, open **Appearance** and arrange the top row from left to right with the title, a spacer, the pull request and the time. Set the title to truncate and hide the other details.

## Compatibility

Tested with T3 Code Beta 0.1.16 on macOS. Some styles depend on the layout and English labels in that version. A T3 update or another language can affect the indicators and toolbar. On narrow windows the controls can collapse to icons.

If something looks wrong, [report a bug](https://github.com/whereareiam/t3code-theme-remix/issues/new/choose) with your T3 version, window size and appearance.

## Build from source

With [Bun](https://bun.sh/) installed, run these commands from the repository root.

```sh
bun install --frozen-lockfile
bun run build
t3 theme set ./dist/remix.json
```

See [Contributing](CONTRIBUTING.md) to edit the styles, check a build or prepare a release.

## License

Remix is available under the [MIT License](LICENSE). The downloadable theme includes the license notice.
