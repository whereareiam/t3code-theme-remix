# Contributing to Remix

## Change the theme

Use Bun 1.4.4 to match CI. Run `bun install --frozen-lockfile` once. The palettes and theme metadata live in [theme.json](src/theme.json). [theme.css](src/theme.css) sets the order of the stylesheets.

| File                                     | What to edit                                              |
| ---------------------------------------- | --------------------------------------------------------- |
| [sidebar.css](src/sidebar.css)           | Session indicators, title bar, Settled and sidebar footer |
| [composer.css](src/composer.css)         | Message editor, attachments, toolbar and scroll fade      |
| [conversation.css](src/conversation.css) | Chat alignment, command groups and subagents              |
| [details.css](src/details.css)           | Thread Details panel, sections and related threads        |

Import each area once in `theme.css`. PostCSS inlines the imports and keeps native CSS nesting. The build inserts the resulting CSS into the theme and writes `dist/remix.json`. T3 Code accepts up to 100,000 characters of CSS. Keep all styles self-contained.

Run `bun run format` to format changes and `bun run check` to check formatting, run tests and build. Load the output with `t3 theme set ./dist/remix.json`. To test a local build under a separate ID, use `t3 theme set --id remix-dev ./dist/remix.json`. This switches the active theme. Use `t3 theme set remix` to return to an installed release.

Check the affected area in light and dark mode. Try narrow and wide windows with both panels open and closed. For composer changes, check an empty draft, a multiline prompt and a running conversation. For agent changes, check a single delegation and an expanded group.

## Refresh the README screenshots

On macOS, install Google Chrome, Git, Node.js 24 and the T3 Code CLI (`t3`). From the repository root, run these commands after changing the theme.

```sh
bun install --frozen-lockfile
bun run screenshots
```

The command builds Remix, starts the T3 Code web client on loopback with a temporary home directory and opens a fresh Chrome profile. A local demo provider supplies the sample messages, commands, usage figures and subagents. No model account is required. The sample commands are displayed as text. The workspace and browser close after the capture.

Review all four images in [the screenshots folder](.github/assets/screenshots) before committing. In both appearances, check that the 2800 × 1820 workspace shows Settled, the highlighted pull request and both agents in Lineage. The separate pull request header should show the Rebase and merge button and passing checks. Timestamps, durations and animation frames can vary.

[workspace.js](scripts/screenshots/workspace.js) supplies fictional pull request data over the local connection. T3 renders both views without a code host account. Before writing the files, the command checks the merge action, the Settled button while scrolling, reduced motion, Lineage in a fork, the question composer, grouped threads and spacing around a simulated disk warning.

Tested with T3 Code Beta 0.1.16. If an update changes the interface, check the English control names in [capture.js](scripts/screenshots/capture.js). The project list lives in [workspace.js](scripts/screenshots/workspace.js) and the sample conversation and provider protocol live in [provider.js](scripts/screenshots/provider.js).

## Pull requests and release notes

Open a pull request against `dev` or stack it on another branch. Include before and after images for visual changes, with the same window size and panel state. Remove private details.

Use a past-tense title in the form `Area: Description`, for example `Composer: Kept the model and permissions on one line`. The release draft groups titles by area. Use Sidebar, Composer, Conversation, Thread details, Theme, Dependency or Releases where applicable.

Pick exactly one category. If you cannot add a label, a maintainer can add it and the metadata check runs again.

| Label            | Use for                                      | Changelog    |
| ---------------- | -------------------------------------------- | ------------ |
| `feature`        | A new user-facing feature                    | What’s new   |
| `change`         | A change to appearance or compatibility      | Enhancements |
| `bug`            | A fix for a bug in a published release       | Fixes        |
| `dependencies`   | Tool and dependency updates                  | Dependencies |
| `skip-changelog` | Internal work and fixes only needed on `dev` | Omitted      |

Add `major` when users must take action on upgrade. A feature raises the minor version. Other changes default to a patch. The `suggestion` and `upstream` labels track undecided ideas and work that depends on T3 Code.

## Prepare a release

Each push to `dev` updates the draft. Put the summary, compatibility notes and any upgrade steps in [release-notes.md](.github/release-notes.md). Its front matter must match the resolved version, without a `v` prefix. The draft combines those notes with the merged pull requests.

Review the draft and publish it on GitHub. **Release Build** checks out the tag, runs the checks and attaches `remix.json`. To replace a missing asset, run that workflow manually with the published tag. **Development Build** creates a downloadable test build from a branch, tag or commit without publishing a release.
