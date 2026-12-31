# <img src=".github/icon-192.png" width="34" height="34" alt=""> Itholds

**Which conclusions still hold when a premise changes?** Check support and contradictions across linked Markdown notes, locally.

[Try the demo](https://itholds.app/#demo) · [Install](#install-a-release) · [Read the docs](https://itholds.app/docs/) · [Build from source](#local-build)

## Which pier should the sign point to?

A draft says East Pier. The harbor notice says West Pier. Accept both and the notice is in conflict, so the boarding sign lacks support.

![Boarding sign verdict. Accept both timetables and the sign has a Gap. Accept only the harbor notice of the two and the sign Holds.](.github/ferry.svg)

Stop accepting the draft and the **West Pier** sign now holds. The fare stays the same. [Try the change in four notes](sample-vault/README.md).

You choose the starting points and links. Itholds checks what follows from them. It cannot tell which timetable is true.

## Install a release

Use Node 20+ and npm for the command line or MCP. Linux is tested. macOS and Windows are unverified. Use a disposable copy of your notes without symlinks.

### Command line

The npm package is `@itholds/cli`. Run it with `itholds`.

```sh
npm install -g --ignore-scripts @itholds/cli
itholds --version
```

The second command prints the installed version. If npm reports `EEXIST`, check `command -v itholds` and `npm prefix --global` for another installation. Avoid forced overwrites.

In a copy of the [sample vault](sample-vault), run `itholds check .` to see the conflicts, then `itholds impact . draft` to preview removing the draft. [CLI options and examples](packages/cli)

### Edit a local map

Run `itholds canvas .` in a disposable copy of the sample vault. The bundled editor opens in your browser and autosaves changes to top-level Markdown files. Clear **Starting point** on the draft timetable and wait for **Saved to folder**. The boarding sign should now hold.

Select the boarding sign and choose **Highlight dependencies** to see which notes it relies on, or **Preview withdrawing** on the draft to see what would change without editing anything. Press Ctrl+K, or ⌘K on a Mac, to search notes and run commands. Each note opens as a Markdown page with its typed links. The canvas also has undo, one-click layout and browser review of `itholds-mcp --propose` proposals.

Use `itholds canvas . --no-open` to print the private link without opening a browser. Keep the link private because it grants write access. Press Ctrl+C to stop. See [limits and recovery](packages/cli/README.md#local-canvas) before editing your own notes.

### MCP

```sh
npm install -g --ignore-scripts @itholds/mcp
```

**`itholds-mcp <folder>` lets the agent create, edit and link claims directly in that folder**, with no confirmation and no Git requirement. Add `--read-only` before the path for four tools that never write, or `--propose` to approve each edit yourself in the canvas or with `itholds-mcp --review` in a separate terminal.

Set your client's stdio command to `itholds-mcp` with `--read-only` and the absolute path to the copy as arguments. Call `check` with `{}`. Clients may log or forward complete notes. [Modes, tools and review](packages/mcp)

Remove the scoped tools individually with `npm uninstall --global @itholds/cli` or `npm uninstall --global @itholds/mcp`.

### Obsidian desktop

[Install the desktop plugin](packages/obsidian) in a test vault. Run **Itholds: Open claims** and open `sign.md` to trace the gap back to its source. With the CLI installed, right-click a folder and choose **Open in local canvas**. See [supported folders](packages/obsidian#open-the-local-canvas).

### Offline installation

Download the archive and SHA256SUMS from the same [GitHub release](https://github.com/itholds/itholds/releases) into a separate empty directory for each tool. Use the version printed on the downloaded archive. From the download directory run the matching command.

```sh
# cli-v0.3.0
sha256sum -c SHA256SUMS &&
  npm install -g --offline \
    --ignore-scripts \
    ./itholds-cli-0.3.0.tgz
```

```sh
# mcp-v0.2.0
sha256sum -c SHA256SUMS &&
  npm install -g --offline \
    --ignore-scripts \
    ./itholds-mcp-0.2.0.tgz
```

## Local build

Use Bun 1.4.5, Node 20+, npm, Python 3.10+, Bash, tar and sha256sum on Linux. The branch and merge tests require Git 2.28+. Installed tools do not require Git. Run from the repository root.

```sh
bun install --frozen-lockfile \
  --ignore-scripts
bun run check
bun run test
bun run build
node packages/cli/dist/itholds.cjs \
  check sample-vault --json
bun run verify
```

To try the canvas from source after building, copy the sample notes first.

```sh
folder=$(mktemp -d) &&
  cp sample-vault/*.md "$folder/" &&
  node packages/cli/dist/itholds.cjs canvas "$folder"
```

Verification rebuilds all three tools, checks notices and archive contents, and tests clean installs and removal. To keep the files, run `bash scripts/verify.sh /tmp/itholds-releases` with a new output directory.

### Contributing

- **Change the local canvas** · [Build the offline UI and run the browser test](apps/canvas).
- **Change a verdict** · Start with the [engine](packages/engine), [note format](packages/engine/SPEC.md) and [checking rules](packages/engine/RULES.md).
- **Change a tool** · Compare the [CLI](packages/cli), [MCP](packages/mcp) and [Obsidian](packages/obsidian) results on the same [four notes](sample-vault).
- **Prepare a release** · Follow the [maintainer guide](RELEASING.md) for independent versions and review gates.

## Licensing

The CLI, local canvas, MCP server and Obsidian plugin each include their own MIT license and third-party notices. The internal engine declares MIT in its package metadata. No repository-wide license is specified.
