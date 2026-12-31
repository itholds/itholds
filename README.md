# Itholds

Check support and contradictions in linked Markdown notes. Work on a copy of your notes. The checker evaluates the links and starting points you supply. It cannot establish truth.

## Local build

Use Bun 1.4.5, Node 20+, npm, Python 3.10+, Bash, tar and sha256sum on Linux. Run these commands at the repository root.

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

## Local installation

Run `npm pack --offline` inside [packages/cli](packages/cli) or [packages/mcp](packages/mcp). Install the resulting archive with `npm install --global --offline --ignore-scripts ./ARCHIVE.tgz`, substituting its filename. Run `itholds --help` or point an MCP client at `itholds-mcp` with an absolute notes directory as its argument. Remove the installed package with `npm uninstall --global itholds` or `npm uninstall --global itholds-mcp`.

For [Obsidian](packages/obsidian), copy main.js, manifest.json, styles.css, LICENSE and THIRD-PARTY-NOTICES.txt from packages/obsidian into a new .obsidian/plugins/itholds folder in a disposable vault. Enable Itholds in Community plugins. Disable it before removing that folder.

## Licensing

The CLI, MCP server and Obsidian plugin each include their own MIT license and third-party notices. The internal engine declares MIT in its package metadata. No repository-wide license is specified.
