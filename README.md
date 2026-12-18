# Remix for T3 Code

Remix brings layout ideas from several coding agent apps to [T3 Code](https://github.com/pingdotgg/t3code). It keeps the conversation centered between the open panels and puts the machine, permissions and model on one line below the editor.

- **Sidebar** — blue dots mark completed work, yellow dots request your attention, and a ring shows work in progress. Settled threads open above the disclosure.
- **Conversation** — chevrons identify expandable command groups. A thin guide connects subagents, with their status and elapsed time alongside each title.
- **Thread Details** — a divider separates the panel from the conversation. The panel shares the chat background.

Remix is a theme for T3 Code desktop and web. It includes dark and light palettes and uses the app's built-in controls.

## Install

Download `remix.json` from [Releases](https://github.com/whereareiam/t3code-theme-remix/releases) or [build it locally](#build-from-source). With the T3 CLI installed, run the following in the directory containing the file.

```sh
t3 theme set ./remix.json
t3 theme show
```

The active theme should read `remix`. Run the same command with a newer file to update. To return to the stock theme, run `t3 theme set t3-code`.

The command changes the theme for the desktop app on that machine and the web app served by that environment. If you connect to a remote server from a desktop app, install Remix on the desktop machine too.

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
