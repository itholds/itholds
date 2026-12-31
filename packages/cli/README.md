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

## Local canvas

In a build with the canvas included, run the following on a local folder you trust.

```sh
itholds canvas ./notes
itholds canvas ./notes --no-open
```

The first command opens your browser. Both commands print a private URL and serve the bundled app offline at a random port on 127.0.0.1. Anyone with the URL and access to this loopback port can read and edit claims. Keep the URL private. Press Ctrl+C to stop the server and expire the session. For development only, `ITHOLDS_CANVAS_DIR` can point to a separate trusted build containing `index.html`, `app.js` and `app.css`. That code gets the same access to notes.

The canvas reads visible top-level UTF-8 `.md` files only. Use a flat folder so that the recursive `check` command sees the same claims. Ordinary Markdown stays out of the map. Linked notes, invalid claim metadata, files over 8 MiB or more than 32 MiB of Markdown prevent opening. Each save request is limited to 32 MiB of JSON. Browser layout storage is scoped to the origin and folder and may reset on a new launch.

Edits autosave to Markdown. Omission never deletes a file. If the folder changes, review disk changes before retrying. Avoid concurrent editors or sync tools during a save. The CLI checks revisions and stages the entire batch, then publishes each file atomically. A batch spanning multiple files can be interrupted between writes. Keep an independent backup.

If a save stops with a `.itholds-canvas` directory left behind, stop all canvas processes for that folder and copy the entire folder including hidden files before recovery. Check `manifest.json` inside that directory. Each array index starting at zero identifies a target by name. For example, `0.before` contains the prior text of the first existing target, and `0.after` is the staged replacement if still present. A target marked `created` had no previous file. Compare the copies with current files, restore the versions you want and move the recovery directory outside the notes folder before restarting. If the manifest is missing or incomplete, keep the copies and review the folder manually.

## Troubleshooting

- **No claims** — Check that the folder contains UTF-8 `.md` files with claim frontmatter. The CLI skips hidden entries and ordinary prose.
- **Exit codes** — Success returns 0. With `--strict`, unresolved findings or missing references return 1. Usage or input errors return 2. See `itholds --help`.
- **Privacy** — Use a disposable folder without symlinks. The check and impact commands read recursively. Review paths and claim data before sharing reports.

Remove with `npm uninstall --global @itholds/cli`.
