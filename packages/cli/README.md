# Itholds CLI

Edit linked Markdown claims offline with `itholds canvas`. Use `itholds check`, `itholds deps` and `itholds impact` for read-only reports.

[Four-note example](https://github.com/itholds/itholds/tree/main/sample-vault) · [Note format](https://github.com/itholds/itholds/blob/main/packages/engine/SPEC.md) · [Checking rules](https://github.com/itholds/itholds/blob/main/packages/engine/RULES.md)

## Install

Use Node 20+ with npm. Linux is tested. The npm package is `@itholds/cli`. Run it with `itholds`.

```sh
npm install -g --ignore-scripts @itholds/cli
itholds --version
```

The second command prints the installed version. To install without the registry, use a [verified release archive](https://github.com/itholds/itholds#offline-installation) or a [local build](https://github.com/itholds/itholds#local-build). If npm reports `EEXIST`, check `command -v itholds` and `npm prefix --global` for another installation. Avoid forced overwrites.

## Try the ferry example

Open a terminal inside a copy of the sample vault containing the four claims and README.md.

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

## Trace dependencies

```sh
itholds deps . sign
itholds deps . sign --json
```

In the sample vault, `notice` appears upstream of `sign` even while the timetables conflict. The command follows full and joint support in both directions regardless of verdicts or starting points. It leaves files unchanged.

Upstream claims support the selected claim. Downstream claims depend on it. Depth counts the fewest support steps, and `joint` marks a step that requires multiple premises on a shortest path. **Cycle** lists the members of the support cycle containing the selected claim, if any.

The version 1 JSON report includes `id`, `upstream`, `downstream`, `edges` with their premises, and `cycle`. An unknown ID prints an error to stderr and exits with code 2.

## Local canvas

Start with a disposable copy of a trusted folder. Choose one of these commands. Edits autosave to Markdown.

```sh
itholds canvas ./notes
itholds canvas ./notes --no-open
```

The first command opens your browser. Both commands print a private URL and serve the bundled app offline at a random port on 127.0.0.1. Anyone with the URL and access to this loopback port can read and edit claims. Keep the URL private. Press Ctrl+C to stop the server and expire the session. For development only, `ITHOLDS_CANVAS_DIR` can point to a separate trusted build containing `index.html`, `app.js` and `app.css`. That code gets the same access to notes.

The canvas reads visible top-level UTF-8 `.md` files only. Use a flat folder so that the recursive `check` command sees the same claims. Ordinary Markdown stays out of the map. Use distinct filenames up to 255 UTF-8 bytes including the extension. Symlinks and hard links to notes, invalid claim metadata, files over 8 MiB or more than 32 MiB of Markdown prevent opening. Each save request is limited to 32 MiB of JSON. Browser layout storage is scoped to the origin and folder and may reset on a new launch.

### Work in the canvas

- **Note pages.** Select a note to open its Markdown page beside the map, or expand it to a full page. The page lists incoming and outgoing links by type and explains the current state. **Preview** renders the body without loading anything from the network.
- **Undo and redo.** Ctrl+Z and Ctrl+Shift+Z or Ctrl+Y, or ⌘Z and ⇧⌘Z, cover text, links, starting points and layout. Typing groups into steps. Outside changes and **Load disk** clear the history so undo never restores older folder contents.
- **Arrange notes.** One click lays the map out deterministically from IDs and links. It moves positions only, never writes Markdown and is one undo step.
- **Commands.** Press Ctrl+K, or ⌘K, to search notes by ID, title, statement or body and run any available action. **Create claim** adds a note from your text.
- **Dependencies.** On a note page, **Highlight dependencies** tags notes upstream, downstream or in a support cycle, following full and joint support. **Preview withdrawing** lists the state changes `itholds impact` would report for that note. Both are read-only and never change notes or undo history.

### Review agent proposals

An agent connected to `itholds-mcp --propose <folder>` cannot write. It returns a proposal token instead. To review it in the canvas, open the canvas on the same folder, choose **Review proposal** and paste the token. The canvas rebuilds the proposal from the current files and shows the file, its Markdown diff, any claim whose verdict changes, and folder totals before and after. Nothing is written until you choose **Accept and write**. **Reject** leaves the folder unchanged.

- Accept stays disabled while the board has unsaved or paused edits, so a proposal never overwrites your draft. Save, retry or export first.
- Each preview opens one single-use review in the running CLI. Accepting rebuilds the proposal again and checks that the folder revision is still the one you reviewed. A token from another folder, a token already applied or any Markdown change during review is refused. Ask the agent for a fresh proposal.
- The agent has no approval tool, and the browser session token never reaches it. Keep the canvas URL, this browser and your terminal away from the agent. An agent that controls your OS account could bypass any review.
- `itholds-mcp --review <folder>` in a trusted terminal remains available and applies the same checks. Direct edits from the default `itholds-mcp <folder>` mode appear in the canvas like any other outside change, and `--read-only` never writes.

### Conflicts and recovery

If another editor changes a note while you have unsaved work, choose **Export draft** before **Load disk**. Compare the Markdown in the ZIP with the current files and reapply the edits you want. Reloading the same tab can recover a draft while the server is running and the folder is readable. Drafts use unencrypted browser session storage. If storage fails, export before leaving.

Omitting a note from a save never deletes it. Avoid concurrent editors or sync tools during a save. The CLI checks revisions and stages the entire batch, then publishes each file atomically. A batch spanning multiple files can be interrupted between writes. Keep an independent backup.

If a save stops with a `.itholds-canvas` directory left behind, stop all canvas processes for that folder and copy the entire folder including hidden files before recovery. Check `manifest.json` inside that directory. Each array index starting at zero identifies a target by name. For example, `0.before` contains the prior text of the first existing target, and `0.after` is the staged replacement if still present. A target marked `created` had no previous file. Compare the copies with current files, restore the versions you want and move the recovery directory outside the notes folder before restarting. If the manifest is missing or incomplete, keep the copies and review the folder manually.

## Troubleshooting

- **No claims** — Check that the folder contains UTF-8 `.md` files with claim frontmatter. The CLI skips hidden entries and ordinary prose.
- **Missing or unsafe canvas bundle** — CLI 0.3.0 and earlier refuse the canvas when pnpm or Bun installed the package, including `pnpm dlx` and `bunx`, because those tools hard-link files from their package store. Upgrade to 0.3.1 or later. The canvas still refuses a bundle inside or around the notes folder, symlinked files, a hard-linked `ITHOLDS_CANVAS_DIR` build and any bundle file that is also an entry of the notes folder.
- **Exit codes** — Success returns 0. With `--strict`, unresolved findings or missing references return 1. Usage or input errors return 2. See `itholds --help`.
- **Privacy** — Use a disposable folder without symlinks. The check, deps and impact commands read recursively. Review paths and claim data before sharing reports.

Remove with `npm uninstall --global @itholds/cli`.
