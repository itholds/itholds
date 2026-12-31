# Release one tool

Use the public itholds/itholds repository. Keep the engine and Obsidian npm workspaces private. Each product has its own stable x.y.z version. Change only the intended package version, refresh bun.lock with `bun install --ignore-scripts` and review the diff. For Obsidian also update manifest.json and append the version and minimum app version to versions.json. Keep the obsidian-min type dependency aligned. Run the [desktop walkthrough](packages/obsidian) in a test vault before claiming host compatibility. CI tests two API declaration versions and a simulated host. Verification also installs the MCP archive and checks that unknown or conflicting modes fail closed and that `--read-only` exposes the four tools without changing the sample vault. It applies direct default edits to a disposable copy with CLI parity, and checks that a concurrent write is refused. It also drives a disposable copy of the sample vault through `--propose`, a rejected and an approved terminal review on a pseudo-terminal, a stale token and CLI report parity.

## GitHub

Configure the github-release and npm GitHub environments to allow only the main branch and require reviewer approval. Protect main and review changes to release code. No repository credentials or npm secrets are needed. A workflow environment name alone does not enforce approval.

After merging, verify the public main SHA and green checks. Run from the repository with GitHub CLI. Set product to cli, mcp or obsidian and enter the reviewed 40-character SHA.

```sh
product=cli
version=0.2.0
commit=$(gh api repos/itholds/itholds/commits/main --jq .sha)
echo "$commit"
gh workflow run release.yml --ref main -f product="$product" -f version="$version" -f commit="$commit" -f mode=verify
gh run list --workflow release.yml
```

Inspect the successful run and its artifact. To create the public GitHub release, dispatch again with `-f mode=github`. The workflow checks current main again, refuses an existing tag and compares downloaded assets with the verified build. CLI and MCP tags use cli-vX.Y.Z and mcp-vX.Y.Z. Only the bare X.Y.Z plugin tag is marked latest. Each release includes SHA256SUMS. If a publish fails, inspect tags, drafts and public assets before retrying. Never overwrite a published version.

## npm owner setup

The CLI uses `@itholds/cli` (executable `itholds`, archive `itholds-cli-0.1.1.tgz` for the first scoped release). The MCP server uses `@itholds/mcp` (executable `itholds-mcp`). From 0.2.0 the default mode writes supported edits directly. `--read-only` keeps the four 0.1.0 tools, and `--propose` drafts proposals that only the separate `--review` terminal can apply. Leave the original `itholds@0.1.0` and `cli-v0.1.0` archive `itholds-0.1.0.tgz` intact. Never publish a scoped build under the old name. Test upgrading in a temporary global prefix by removing the old package first. Both install the same executable.

The CLI migration does not release MCP or Obsidian. Changes to a packaged README affect the next archive. Use the historical tag to reproduce an older release.

Use a verified owner account with 2FA. Confirm `npm whoami`, scope control and publish rights in npm, and check `npm view PACKAGE maintainers`. A 404 cannot establish availability or ownership. Stop if the name or scope belongs to someone else. Do not install unverified packages by name.

For a new package without settings, the owner must first bootstrap it. After release approval, download the matching GitHub tarball and SHA256SUMS into a clean directory outside the workspace. Verify the release and sign in interactively on a trusted machine. Publish only the selected verified archive using `sha256sum -c SHA256SUMS && npm publish ./*.tgz --ignore-scripts --access public --registry=https://registry.npmjs.org/`. This initial manual publication does not have Actions provenance. Never publish that version again.

Before the next version, configure [npm Trusted Publishing](https://docs.npmjs.com/trusted-publishers/) in each package’s settings. Select GitHub Actions, organization `itholds`, repository `itholds`, workflow filename `release.yml`, environment `npm` and explicitly allow direct `npm publish`. Require two-factor authentication and disallow tokens. Check each package separately with `npm trust list PACKAGE`. A new configuration must complete its first successful trusted publish **within two days after creation**. A manual bootstrap does not validate it. If it expires, delete the expired configuration and recreate it just before the next approved release. The deadline applies to initial validation, not subsequent releases.

For an unpublished version with trust in place, use the same reviewed main commit and version as the GitHub release. Dispatch before main advances.

```sh
gh workflow run release.yml --ref main -f product="$product" -f version="$version" -f commit="$commit" -f mode=npm
```

Only the publish job receives OIDC permission. It uses GitHub-hosted Node 26.15.0 with npm 11.21.3, checks the tag and downloaded files against a fresh build and publishes the matching tarball with automatic provenance. Check `npm view PACKAGE@VERSION dist.integrity dist.attestations`, compare the integrity with the verified tarball and test a clean install before recommending registry installs. If main moved, stop and review a new release. GitHub downloads remain usable independently.
