# Itholds engine

The CLI, MCP server and Obsidian plugin share the same checking rules. This private workspace is for source contributors.

[Note format](SPEC.md) · [Checking rules](RULES.md) · [Full build](https://github.com/itholds/itholds#local-build)

## Check four claims

Use Bun 1.4.5 on Linux. Run these commands at the repository root with a clean copy of the sample.

```sh
bun install --frozen-lockfile \
  --ignore-scripts
bun -e '
  import { load, check } from
    "./packages/engine/src/index.ts";
  const {graph} = load("sample-vault");
  const sign = ids =>
    check(graph, ids).claims.sign;
  console.log(sign().state);
  const ids = ["notice", "fare"];
  console.log(sign(ids).state);
'
```

Expect **Gap** followed by **Holds**. Both timetables start accepted. Replacing the starting points leaves the harbor notice unopposed and keeps the fare accepted. The examples read the files without saving changes.

## Where to make a change

- [Markdown loader](src/markdown.ts) reads visible UTF-8 Markdown files recursively. Use trusted copies without symlinks. Keep exports in fresh directories.
- [Graph validation](src/graph.ts) checks IDs and relationships. If a note fails, compare its frontmatter with the [harbor notice](../../sample-vault/notice.md).
- [Rules](src/rules.ts) compute findings. [Reports](src/report.ts) summarize them for callers. Keep paths and note contents out of public test logs.

## Test

Install Git 2.28+ for the merge fixtures. If the tests fail to start a branch, check `git --version`. Run from the repository root.

```sh
bun run --cwd packages/engine check
bun run --cwd packages/engine test
```

For rule changes, also run the [full suite](https://github.com/itholds/itholds#local-build) to compare the tools.
