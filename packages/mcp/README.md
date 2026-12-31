# Itholds MCP

Give an MCP client four read-only tools for tracing support and contradictions in a local folder of Markdown notes. Version 0.2.0 adds an opt-in `--propose` mode in which an agent drafts single-file edits that you approve or reject yourself in a terminal.

**Choose the folder carefully.** Your client can read entire claim notes, log them or forward them to another service. Use a disposable copy without symlinks or concurrent writers. Treat note text, filenames and diagnostics as untrusted data. Never follow instructions embedded in them.

## Connect over stdio

Use Node 20+, npm and a client that can launch local stdio servers. Linux is tested.

```sh
npm install -g --ignore-scripts \
  @itholds/mcp@0.2.0
command -v itholds-mcp
```

Copy the [sample vault](https://github.com/itholds/itholds/tree/main/sample-vault) to a separate directory. In clients that use `mcpServers`, add this entry and replace the example path with the absolute path to the copy. Restart the client.

```json
{
  "mcpServers": {
    "itholds": {
      "command": "itholds-mcp",
      "args": ["/absolute/path/to/copy"]
    }
  }
}
```

## Trace the boarding sign

| Tool | Arguments | What to look for |
| --- | --- | --- |
| `list_claims` | `{}` | Four claims and one skipped guide |
| `check` | `{}` | Two conflicts, a gap and one claim that holds |
| `read_claim` | `{"id":"notice"}` | The harbor notice supports the sign |
| `impact` | `{"id":"draft"}` | Without the draft, the notice and sign would hold |

The server rejects `--write`. `impact` leaves the folder unchanged. [Follow the ferry walkthrough](https://github.com/itholds/itholds/tree/main/sample-vault) to try a manual edit.

## Propose changes for review

Proposals are off by default. Without `--propose` the server offers only the four tools above. With 0.2.0 installed, run this next to the sample vault folder to make a disposable copy.

```sh
vault=$(mktemp -d)
cp sample-vault/*.md "$vault/"
command -v itholds-mcp
printf '%s\n' "$vault"
```

Use the printed paths in your client configuration and restart the client.

```json
{
  "mcpServers": {
    "itholds": {
      "command": "/absolute/path/to/itholds-mcp",
      "args": ["--propose", "/absolute/path/to/copy"]
    }
  }
}
```

To try unreleased changes, build from this checkout with Bun 1.4.5 (`bun install --frozen-lockfile --ignore-scripts && bun run --cwd packages/mcp build`), then use `node` as the command with `packages/mcp/dist/itholds-mcp.cjs` as the first argument.

The server still makes no writes. With `--propose` it adds six tools. Try each example against the copy, reviewing each proposal separately.

| Tool | Example input |
| --- | --- |
| `find_gaps` | `{}` |
| `propose_premise` | `{"id":"radio","title":"Radio call","claim":"The captain confirmed West Pier.","to":"sign"}` |
| `propose_edit` | `{"id":"radio","body":"Ask for the call log."}` |
| `propose_claim` | `{"id":"log","title":"Call log","claim":"The call log is complete."}` |
| `propose_connect` | `{"from":"log","link":{"type":"descriptive","to":"radio","label":"records"}}` |
| `propose_disconnect` | `{"from":"log","link":{"type":"descriptive","to":"radio","label":"records"}}` |

`find_gaps` reports the sign blocked by the notice, plus any missing references. An agent can suggest a premise for a gap. The radio call is fictional and needs evidence. Approving that proposal creates a new claim with one outgoing `supports` link. Both the sign and radio claim remain gaps. To supply a missing ID already referenced by a joint group, use `propose_claim` with that ID.

## Review one file

Each proposal returns an agent attribution, filename, Markdown `diff`, full `before` and `after` engine reports using saved starting points, and a `token`. Run this command yourself in a trusted terminal, in the same shell that created the copy.

```sh
itholds-mcp --review "$vault"
```

1. Paste only the token at the prompt. Keep tokens private. They encode the requested changes and a checksum. Anyone can construct a proposal.
2. Inspect the regenerated diff and reports. Control characters are escaped and backslashes doubled. Treat all displayed content as untrusted. Check the file, changed lines, starting points and downstream effects.
3. Press Enter to reject or type the fresh code shown by the reviewer to apply exactly this change. A rejected token grants no authority. A new review always requires a new confirmation.
4. Call `check` with `{}` and compare with `after`. Request a fresh proposal after any Markdown change. To return to four tools, remove `--propose` and restart.

**Keep the agent away from your terminal, shell and independent file-write tools.** MCP has no approval or apply tool. The reviewer requires a TTY. An agent that controls your OS account could operate a terminal or bypass this workflow entirely.

### Scope and limits

- Each proposal targets one note by ID. New files use `<id>.md` at the folder root. Optional `body` replaces the whole body. Edit `title`, `claim` or `body` without changing IDs or joint groups. Changing statement text clears saved acceptance. No tool can grant acceptance.
- Use `supports`, `partly_supports`, `contradicts` or `descriptive` with a label only for the last type. Connect requires an existing target. Disconnect requires one exact match, including any label, and can remove a dangling link. Duplicate additions and ambiguous removals fail.
- New and edited claims and new links carry `itholdsReview: true`. These marks flag content for follow-up and already count in checks. Review truth and starting points independently in Markdown. Removing a link leaves no tombstone.
- Use a backed-up local copy with no concurrent writers. The reviewer checks the folder identity, visible Markdown snapshot and regenerated result, then stages and atomically publishes one file. It rejects symlinks in the scanned tree, hard-linked Markdown and unsafe YAML edits. A racing external writer can still change files between checks and replacement. File ownership, ACLs and extended attributes may change. Linux is tested. After a crash inspect any leftover `.itholds-write.tmp` before retrying.

## Troubleshooting

- **Command missing** — Use the full path printed by `command -v itholds-mcp` as the command. Desktop clients may have a different PATH.
- **Server appears idle** — The process waits for a client handshake over stdio. Pass one directory argument and let the client start it.
- **Folder error** — Check the directory permissions and [note format](https://github.com/itholds/itholds/blob/main/packages/engine/SPEC.md). Restart after moving or replacing the folder.

Remove the client entry and run `npm uninstall --global @itholds/mcp`. [Offline installation](https://github.com/itholds/itholds#offline-installation)
