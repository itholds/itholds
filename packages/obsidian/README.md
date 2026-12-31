# Itholds for Obsidian desktop

Use Obsidian desktop 1.7.2 or later with a disposable vault. Download the plugin zip and SHA256SUMS from the same [numeric release](https://github.com/itholds/itholds/releases). Verify the zip hash against its line in SHA256SUMS. Extract into the vault's `.obsidian/plugins/` directory. The resulting `itholds/` folder must directly contain main.js, manifest.json, styles.css, LICENSE and THIRD-PARTY-NOTICES.txt. You can also copy those five verified files individually.

Reload Obsidian, allow community plugins only if you trust the code and enable Itholds. Open the [sample vault](../../sample-vault) notes in that test vault and run **Itholds: Open claims**. Check that opening sign.md shows a gap and that selecting Harbor notice opens notice.md. Change the accepted flag in draft.md as described in the walkthrough and check that the pane refreshes. Preview removal and confirm no notes change.

The plugin reads vault Markdown through the host API. It has no network service. Installed community plugins run with broad access. Mobile and community directory installation are unsupported. Disable Itholds before replacing or removing its folder.
