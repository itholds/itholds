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

**Upgrading from `itholds@0.1.0`?** The old package was removed from npm. Check that `npm view @itholds/cli@0.1.1 version` returns `0.1.1` or download the [verified archive](https://github.com/itholds/itholds/releases/tag/cli-v0.1.1) first. Then run `npm uninstall --global itholds` before installing the scoped package. Both packages install the same command.

If npm reports `EEXIST`, check `command -v itholds` and `npm prefix --global` for another installation. Avoid forced overwrites.

```sh
npm install -g --ignore-scripts \
  @itholds/cli@0.1.1
itholds --version
```

Expect `0.1.1`. If npm cannot find the package, use the [offline installation](#offline-installation).

In a copy of the [sample vault](sample-vault), run `itholds check .` to see the conflicts, then `itholds impact . draft` to preview removing the draft. [CLI options and examples](packages/cli)

### Read-only MCP

```sh
npm install -g --ignore-scripts \
  @itholds/mcp@0.1.0
```

Set your client's stdio command to `itholds-mcp` with the absolute path to the copy as its only argument. Call `check` with `{}`. Clients may log or forward complete notes. [Client configuration and tools](packages/mcp)

Remove the scoped tools individually with `npm uninstall --global @itholds/cli` or `npm uninstall --global @itholds/mcp`.

### Obsidian desktop

[Install the desktop plugin](packages/obsidian) in a test vault. Run **Itholds: Open claims** and open `sign.md` to trace the gap back to its source.

### Offline installation

Download the archive and SHA256SUMS from the same [GitHub release](https://github.com/itholds/itholds/releases) into a separate empty directory for each tool. For [CLI 0.1.1](https://github.com/itholds/itholds/releases/tag/cli-v0.1.1), follow the same migration steps above. From the download directory run the matching command.

```sh
# cli-v0.1.1 or a local build
sha256sum -c SHA256SUMS &&
  npm install -g --offline \
    --ignore-scripts \
    ./itholds-cli-0.1.1.tgz
```

```sh
# mcp-v0.1.0
sha256sum -c SHA256SUMS &&
  npm install -g --offline \
    --ignore-scripts \
    ./itholds-mcp-0.1.0.tgz
```

The [original CLI archive](https://github.com/itholds/itholds/releases/tag/cli-v0.1.0) remains on GitHub for historical reference.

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

Verification rebuilds all three tools, checks notices and archive contents, and tests clean installs and removal. To keep the files, run `bash scripts/verify.sh /tmp/itholds-releases` with a new output directory.

### Contributing

- **Change the local canvas** · [Build the offline UI and run the browser test](apps/canvas).
- **Change a verdict** · Start with the [engine](packages/engine), [note format](packages/engine/SPEC.md) and [checking rules](packages/engine/RULES.md).
- **Change a tool** · Compare the [CLI](packages/cli), [MCP](packages/mcp) and [Obsidian](packages/obsidian) results on the same [four notes](sample-vault).
- **Prepare a release** · Follow the [maintainer guide](RELEASING.md) for independent versions and review gates.

## Licensing

The CLI, local canvas, MCP server and Obsidian plugin each include their own MIT license and third-party notices. The internal engine declares MIT in its package metadata. No repository-wide license is specified.
