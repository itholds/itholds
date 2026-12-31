# Itholds for Obsidian desktop

Open a note to see what supports it. Follow a blocked claim back to the conflicting notes, or preview what would change without it.

## Install in a test vault

Use Obsidian desktop 1.7.2+ and a disposable copy of the [sample vault](https://github.com/itholds/itholds/tree/main/sample-vault). The walkthrough was tested on Linux with Obsidian 1.16.2. Mobile and community directory installation are unsupported.

Community plugins run with broad access. Only enable code you trust. Itholds reads vault Markdown through the host API and has no network service.

Download [the plugin zip](https://github.com/itholds/itholds/releases/download/0.1.0/itholds-obsidian-0.1.0.zip) and [SHA256SUMS](https://github.com/itholds/itholds/releases/download/0.1.0/SHA256SUMS) into a separate empty directory. On Linux with `sha256sum` and `unzip`, run these commands there.

```sh
sha256sum -c --ignore-missing \
  SHA256SUMS &&
  unzip itholds-obsidian-0.1.0.zip
```

Confirm the zip reports **OK**. Move the extracted `itholds` folder into the test vault’s `.obsidian/plugins/`. Reload Obsidian and enable Itholds in **Community plugins**.

## Follow a conflict

1. Run **Itholds: Open claims** from the command palette. Open `sign.md`. The sign shows **Gap** and the vault has three findings.
2. Under **Blocked by**, select **Harbor notice**. Follow **Draft timetable** under **Conflicts with**.
3. In source mode, change `itholdsAccepted: true` to `itholdsAccepted: false` in `draft.md`. Save and reopen `sign.md`. The sign now shows **Holds**.
4. Expand **What changes without this claim?** to preview removal without editing notes. Restore the draft flag to `true` to reset the example.

## Troubleshooting

- **Missing command** — Check that `.obsidian/plugins/itholds/` directly contains main.js, manifest.json, styles.css, LICENSE and THIRD-PARTY-NOTICES.txt. You can also download these five files from the [same release](https://github.com/itholds/itholds/releases/tag/0.1.0) and verify them against its checksums.
- **Unexpected findings** — Check for extra notes in the vault and compare the [original files](https://github.com/itholds/itholds/tree/main/sample-vault).

Disable Itholds before replacing or removing its plugin folder.
