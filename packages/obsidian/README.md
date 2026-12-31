# Itholds for Obsidian desktop

Open a note to see what supports it. Follow a blocked claim back to the conflicting notes, or preview what would change without it.

## Install in a test vault

Use Obsidian desktop 1.7.2+ and a disposable copy of the [sample vault](https://github.com/itholds/itholds/tree/main/sample-vault). The walkthrough was tested on Linux with Obsidian 1.16.2. Mobile and community directory installation are unsupported.

Community plugins run with broad access. Only enable code you trust. Itholds reads vault Markdown through the host API and has no network service of its own. It starts the separately installed CLI only when you open a local canvas, which then serves that folder on 127.0.0.1.

Download [the plugin zip](https://github.com/itholds/itholds/releases/download/0.2.0/itholds-obsidian-0.2.0.zip) and [SHA256SUMS](https://github.com/itholds/itholds/releases/download/0.2.0/SHA256SUMS) into a separate empty directory. On Linux with `sha256sum` and `unzip`, run these commands there.

```sh
sha256sum -c --ignore-missing \
  SHA256SUMS &&
  unzip itholds-obsidian-0.2.0.zip
```

Confirm the zip reports **OK**. Move the extracted `itholds` folder into the test vault’s `.obsidian/plugins/`. Reload Obsidian and enable Itholds in **Community plugins**.

Version 0.2.0 adds **Open in local canvas**, which needs `@itholds/cli` 0.2.0 or later. If the [releases page](https://github.com/itholds/itholds/releases) does not list plugin 0.2.0 yet, use 0.1.0 by replacing the version in the links and the unzip command above. To upgrade from 0.1.0, disable Itholds, replace the whole `itholds` folder with the new one and enable it again.

## Follow a conflict

1. Run **Itholds: Open claims** from the command palette. Open `sign.md`. The sign shows **Gap** and the vault has three findings.
2. Under **Blocked by**, select **Harbor notice**. Follow **Draft timetable** under **Conflicts with**.
3. In source mode, change `itholdsAccepted: true` to `itholdsAccepted: false` in `draft.md`. Save and reopen `sign.md`. The sign now shows **Holds**.
4. Expand **What changes without this claim?** to preview removal without editing notes. Restore the draft flag to `true` to reset the example.

## Open the local canvas

The plugin can start the [local canvas](https://github.com/itholds/itholds/tree/main/packages/cli#local-canvas) from the installed CLI. Install `@itholds/cli` 0.2.0 or later first. The plugin does not bundle the CLI.

1. Right-click a folder in the file explorer and choose **Open in local canvas**. You can also run **Itholds: Open folder in local canvas** and pick a folder.
2. Itholds saves open editors for notes in that folder, then runs `itholds canvas <folder> --no-open` and opens the private link in your browser. Choosing the folder again reopens the same session.
3. Edit the folder in one place at a time. The canvas refuses a save when a note changed underneath it.
4. Run **Itholds: Stop local canvas** when finished. Wait for **Saved to folder** or choose **Export draft** first. Closing or reloading Obsidian or disabling Itholds also stops every canvas it started.

Supported folders are visible folders inside the open vault, including the vault root. The canvas reads only the top-level `.md` files of the chosen folder. Hidden folders such as `.obsidian`, folders reached through a symlink and anything outside the vault are refused. The CLI applies its own [limits](https://github.com/itholds/itholds/tree/main/packages/cli#local-canvas) and reports refusals in a notice.

Nothing runs until you choose a folder. Itholds starts the CLI directly without a shell and passes the folder as a single argument. By default it finds `itholds` on the PATH Obsidian started with. Desktop launchers often omit the npm global bin folder, so set the absolute path in **Settings → Itholds → Itholds CLI** if needed. Find it with `command -v itholds` in a terminal. The CLI also needs Node 20+ on that PATH. Tested on Linux. Windows npm shims need a shell and are unsupported.

## Troubleshooting

- **Itholds CLI not found** — Install `@itholds/cli` 0.2.0 or later, or set its absolute path in the Itholds settings.
- **No canvas command** — The CLI predates 0.2.0. Upgrade it.

- **Missing command** — Check that `.obsidian/plugins/itholds/` directly contains main.js, manifest.json, styles.css, LICENSE and THIRD-PARTY-NOTICES.txt. You can also download these five files from the [same release](https://github.com/itholds/itholds/releases/tag/0.2.0) and verify them against its checksums.
- **Unexpected findings** — Check for extra notes in the vault and compare the [original files](https://github.com/itholds/itholds/tree/main/sample-vault).

Disable Itholds before replacing or removing its plugin folder.
