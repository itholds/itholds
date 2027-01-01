# Working in this repository

## Where to make changes

- `packages/engine` parses Markdown and evaluates claims and dependencies. Keep shared rules here so every tool agrees.
- `packages/cli` runs folder checks and serves the local canvas.
- `apps/canvas` is the browser editor bundled with the CLI. It autosaves to the selected folder.
- `packages/mcp` exposes tools over stdio and handles proposal review.
- `packages/obsidian` integrates the engine with the Obsidian desktop app.

Follow nearby TypeScript conventions. Add regression tests in the affected workspace. Use only synthetic fixtures. For tests that write files, work on a disposable copy of [sample-vault](sample-vault).

## Preserve MCP write boundaries

Direct mode writes without a server confirmation. Mark new and edited claims and new links with `itholdsReview: true`. Changing claim text also sets `itholdsAccepted: false`.

`--read-only` and `--propose` never write. Proposals return a token. Applying one requires separate approval in the canvas or through `itholds-mcp --review`.

## Run checks

See the [build prerequisites](README.md#local-build). With Bun 1.4.5 and Node.js 26, run these commands from the repository root.

```sh
bun install --frozen-lockfile --ignore-scripts
bun run check
bun run test
bun run build
bun run verify
```

`bun run check` typechecks all workspaces. There is no lint script. Run `git diff --check` to catch whitespace errors. `bun run verify` checks the packaged tools.

After building, run the canvas browser tests from the repository root.

```sh
cd apps/canvas
bun run playwright install --with-deps chromium
bun run test:browser
```

## Releases

Keep version bumps and releases separate from feature PRs. Follow [RELEASING.md](RELEASING.md) for the product being released.
