# Itholds

Check support and contradictions in linked Markdown notes. Work on a copy of your notes. The checker evaluates the links and starting points you supply. It cannot establish truth.

## Install a release

Use the [GitHub releases](https://github.com/itholds/itholds/releases) for this repository. Each tool has its own versions. Until a release exists, use the local build below. A package name alone does not verify its publisher.

For the CLI or read-only MCP server, use Node 20+ with npm. Download the tarball and SHA256SUMS from the same release into a separate empty directory for each tool. Run the corresponding commands there, adjusting the example version as needed. On macOS use `shasum -a 256 -c SHA256SUMS` for verification.

```sh
# cli-v0.1.0
sha256sum -c SHA256SUMS &&
  npm install --global --offline --ignore-scripts ./itholds-0.1.0.tgz
itholds --help
itholds check /absolute/path/to/sample-vault --json
```

```sh
# mcp-v0.1.0
sha256sum -c SHA256SUMS &&
  npm install --global --offline --ignore-scripts ./itholds-mcp-0.1.0.tgz
```

Configure [MCP over stdio](packages/mcp) with `itholds-mcp` and a single absolute folder argument. The client can receive and forward entire notes. Use a disposable folder without symlinks or concurrent writers. Remove either package with `npm uninstall --global itholds` or `npm uninstall --global @itholds/mcp`. Linux is tested in CI. Windows and macOS are unverified.

For [Obsidian desktop](packages/obsidian), choose the numeric tag matching the plugin version, verify the zip and extract it into the test vault’s `.obsidian/plugins/` directory. Follow the plugin guide to enable or remove it.

## Local build

Install Git 2.28+ for the branch and merge tests. Installed tools do not require Git. Use Bun 1.4.5, Node 20+, npm, Python 3.10+, Bash, tar and sha256sum on Linux. Run these commands at the repository root.

```sh
bun install --frozen-lockfile --ignore-scripts
bun run check
bun run test
bun run build
node packages/cli/dist/itholds.cjs check sample-vault --json
bun run verify
```

Verification rebuilds all three tools, checks licenses and file contents, then installs and removes local npm and Bun archives in temporary directories.

Follow the [ferry walkthrough](sample-vault/README.md), then consult the [format guide](packages/engine/SPEC.md) and [checking rules](packages/engine/RULES.md).

To keep verified files, run `bash scripts/verify.sh /tmp/itholds-releases` with a new output directory. Use its cli, mcp or obsidian subdirectory with the instructions above. Maintainers can follow the [release guide](RELEASING.md).

## Licensing

The CLI, MCP server and Obsidian plugin each include their own MIT license and third-party notices. The internal engine declares MIT in its package metadata. No repository-wide license is specified.
