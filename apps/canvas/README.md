# Local canvas

Edit a flat folder of linked Markdown claims in a browser. The CLI serves the editor on loopback. The browser uses the same [engine](../../packages/engine) as the CLI for parsing, graph validation and verdicts. Assets are bundled locally.

## Build and try it

Use Bun 1.4.5 and Node 20+ from the repository root. These instructions require a CLI build with the canvas command.

```sh
bun install --frozen-lockfile --ignore-scripts
bun run --cwd apps/canvas check
bun run --cwd apps/canvas test
bun run --cwd apps/canvas build
bun run build
folder=$(mktemp -d)
cp sample-vault/*.md "$folder/"
node packages/cli/dist/itholds.cjs canvas "$folder" --no-open
```

Open the printed link in a trusted local browser. Treat the link as a write credential. The editor removes the fragment and keeps the session in the tab for reloads. Keep terminal output and browser session data private. Stop the CLI with Ctrl+C when finished.

Select the draft timetable and clear **Starting point**. The boarding sign should now show **Holds**. Wait for **Saved to folder** before closing. Edits save after 650 ms of inactivity. The editor verifies the parsed result after patching YAML values. Edited collections may use flow syntax. Unsupported edits such as changing fields in a flow-style root mapping pause saving.

Select a note to open its page beside the canvas, or expand it to a full page. The page lists incoming and outgoing links by type, explains the current state and lets you follow any connected note. **Preview** renders the body as Markdown. Raw HTML stays text, images show their alt text and nothing loads from the network. Links to other notes in the folder open in the canvas. The selected note, its edits and both scroll positions stay put while you switch between **Page**, **Both** and **Canvas**.

**Undo** and **Redo** cover text, links, starting points and layout. Use Ctrl+Z and Ctrl+Shift+Z or Ctrl+Y, or ⌘Z and ⇧⌘Z on a Mac, including inside the note fields. Typing becomes one step until you pause for a second, switch between typing and deleting, start a new line, or move to another field or note. A paste, cut or drop is its own step. Text being composed with an input method stays one step, and the shortcuts wait until composition ends. Arrow-key nudges of a note merge in the same way. Undo selects the note it changes. The history keeps the last 100 steps, and a new edit discards any redo steps.

**Arrange notes** in the canvas tools lays the map out in one click. Supporting notes sit above the claims they support, connected groups sit side by side and unlinked notes fill rows underneath. The layout depends only on note IDs and links, so the same map always arranges the same way. Support cycles are broken in ID order. Columns leave room for link labels. Arranging changes positions only and never writes to the folder. It is one undo step, and notes only move when you choose to arrange.

Press Ctrl+K, or ⌘K on a Mac, or use **Commands** in the header to open the command palette from anywhere, including inside a note field. Type to search notes by ID, title, statement or body, and press Enter to open the selected note. The palette also lists the actions available right now, with their shortcuts, such as adding or connecting notes, arranging the map, undo and redo, switching views, toggling the starting point and theme, exporting and reviewing a proposal. **Create claim** comes last in the list and uses your text as the statement. When nothing else matches, Enter creates it. Use the arrow keys to move and Escape to close. Focus returns to where you were. The palette waits while an input method is composing and never opens over another dialog. It can open **Review proposal** but cannot accept one.

**Dependencies** on each note page highlights what the note relies on and what relies on it. **Highlight dependencies** tags every note on the canvas as **Upstream**, **Downstream** or **Cycle**, or leaves it plain when outside the support chain, and emphasizes the support links between them. Only full support and joint groups count, the same links checks use. Partial, descriptive and contradiction links never carry support. The page lists both sides with their distance and whether they come through a joint group. **Preview withdrawing** shows which notes would change state if the note and its links were removed, with the same result as `itholds impact`, including contradictions that stop applying. The canvas tags each change, such as **Holds → Gap**. Previews follow your edits while you type but never change notes, the folder or undo history. The trace stays on while you open other notes, from the canvas, the page or Commands, and each page says how its note relates to the traced one. The same actions appear in Commands. Press Escape on the canvas or use the close button in the trace bar to clear it.

Folder mode hides unrelated Markdown and disables deletion, import and map replacement. Adding a note resets undo history. Layout stays in browser storage, keyed by origin and folder ID. A different port starts a fresh layout.

While clean, the editor checks disk every two seconds. External changes and **Load disk** reset undo history, so undo never brings back older folder contents. An undo that would overwrite an edit made outside the browser pauses saving as a conflict instead. If a save conflicts, use **Export draft** before **Load disk**, then reconcile the changes manually. **Retry** is available for transient failures or recovered work with a matching revision. While dirty, the tab keeps an unencrypted board snapshot in session storage. Recovery requires the same tab, running server and readable folder. If browser storage fails, export before leaving.

## Browser regression

After building the tools, install Playwright Chromium and run the paired test. It edits a temporary copy of the synthetic ferry notes, checks that requests stay local and compares the browser verdict with the CLI. To compare the read-only MCP response as well, supply both bundle paths.

```sh
bun x playwright install chromium
bun run --cwd apps/canvas test:browser
cd apps/canvas
node tests/paired.mjs ../../packages/cli/dist/itholds.cjs ../../packages/mcp/dist/itholds-mcp.cjs
```

To test dependency tracing against a temporary synthetic folder with a joint group, a contradiction and a support cycle, pass a CLI bundle or installed `itholds` binary and an optional directory for screenshots. The test compares the withdrawal preview with `itholds impact --json` for every note and checks drafts, undo, Commands, both themes and mobile.

```sh
node tests/dependencies.mjs ../../packages/cli/dist/itholds.cjs
```

To test proposal review with an MCP server running `--propose` against a temporary copy of the synthetic ferry notes, pass the CLI bundle and an MCP executable or bundle, plus an optional directory for screenshots. The test covers session and origin guards, reject, accept, replay, tokens from another folder, stale previews and the unsaved-draft guard, in light and dark on desktop and mobile.

```sh
node tests/proposals.mjs ../../packages/cli/dist/itholds.cjs ../../packages/mcp/dist/itholds-mcp.cjs
```

## Distribution

The workspace is private to the package manager. Its build produces five files in `dist/` for the CLI to package together. They are `index.html`, `app.js`, `app.css`, `LICENSE` and `THIRD-PARTY-NOTICES.txt`. The editor requires the CLI session and API.

First-party code is under the [MIT license](LICENSE). The CSS embeds unmodified [DM Sans](fonts/DM-Sans-OFL.txt) and [Caveat](fonts/Caveat-OFL.txt) WOFF2 files under SIL OFL 1.1. [Third-party notices](THIRD-PARTY-NOTICES.txt) include these licenses, Lucide and Feather icon terms, and the licenses of the bundled JavaScript and Tailwind CSS. The build compares notices with the browser bundle inputs and font licenses. After reviewing a dependency change, run `bun build.ts --update-notices` in this directory and inspect the diff.
