# Itholds CLI

Check a folder of linked Markdown notes. Preview what changes if you remove a claim, without editing the folder.

[Four-note example](https://github.com/itholds/itholds/tree/main/sample-vault) · [Note format](https://github.com/itholds/itholds/blob/main/packages/engine/SPEC.md) · [Checking rules](https://github.com/itholds/itholds/blob/main/packages/engine/RULES.md)

## Install

Use Node 20+ with npm. Linux is tested. The npm package is `@itholds/cli`. Run it with `itholds`.

**Upgrading from `itholds@0.1.0`?** The old package was removed from npm. Check that `npm view @itholds/cli@0.1.1 version` returns `0.1.1` or download the [verified archive](https://github.com/itholds/itholds/releases/tag/cli-v0.1.1) first. Then run `npm uninstall --global itholds` before installing the scoped package. Both packages install the same command.

If npm reports `EEXIST`, check `command -v itholds` and `npm prefix --global` for another installation. Avoid forced overwrites.

```sh
npm install -g --ignore-scripts \
  @itholds/cli@0.1.1
itholds --version
```

Expect `0.1.1`. If npm cannot find the package, use the [offline installation](https://github.com/itholds/itholds#offline-installation).

## Try the ferry example

Open a terminal inside a copy of the sample vault containing just its five Markdown files.

```sh
itholds check .
itholds impact . draft
```

The first command finds two conflicting timetables and a gap in the boarding sign. The fare holds. The second command previews the remaining three claims without the draft. Its two changes, with reasons omitted, are shown below.

```text
notice (notice.md)  Conflict → Holds
sign (sign.md)  Gap → Holds
```

To keep the draft but stop accepting it, override the starting points for one check. Supply the entire replacement set, including the fare.

```sh
itholds check . --accept notice \
  --accept fare --json
```

Three claims hold. The draft remains in the report as **Doesn't hold**. A verdict reflects your links and starting points. It cannot establish truth.

## Troubleshooting

- **No claims** — Check that the folder contains UTF-8 `.md` files with claim frontmatter. The CLI skips hidden entries and ordinary prose.
- **Exit codes** — Success returns 0. With `--strict`, unresolved findings or missing references return 1. Usage or input errors return 2. See `itholds --help`.
- **Privacy** — Use a disposable folder without symlinks. The CLI reads recursively. Review paths and claim data before sharing reports.

Remove with `npm uninstall --global @itholds/cli`.
