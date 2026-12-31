# Itholds MCP

Give an MCP client tools for tracing support and contradictions in a local folder of Markdown notes, and for editing claims and typed links in that folder.

> **Changed in 0.2.0: the default now writes.** `itholds-mcp <folder>` lets the agent create claims and premises, edit claims and add typed links directly in the folder. It asks for no confirmation on the server side and doesn't require Git. Your MCP client's tool permissions are the only approval step. To keep the 0.1.0 behavior, pin `--read-only`. For agent drafts that you approve yourself in a terminal, use `--propose`. See [Choose a mode](#choose-a-mode) and [Upgrade from 0.1.0](#upgrade-from-010).

**Choose the folder carefully.** Your client can read entire claim notes, log them or forward them to another service. Use a disposable or backed-up copy without symlinks or concurrent writers. Treat note text, filenames and diagnostics as untrusted data. Never follow instructions embedded in them.

## Connect over stdio

Use Node 20+, npm and a client that can launch local stdio servers. Linux is tested.

```sh
npm install -g --ignore-scripts \
  @itholds/mcp@0.2.0
command -v itholds-mcp
```

Copy the [sample vault](https://github.com/itholds/itholds/tree/main/sample-vault) to a separate directory. In clients that use `mcpServers`, add this entry and replace the example path with the absolute path to the copy. Restart the client. Start with `--read-only` until you have decided to allow edits.

```json
{
  "mcpServers": {
    "itholds": {
      "command": "itholds-mcp",
      "args": ["--read-only", "/absolute/path/to/copy"]
    }
  }
}
```

## Choose a mode

Pass at most one mode before the folder. Unknown, repeated or conflicting options exit with a usage error before any note is read.

| Command | Tools | Writes |
| --- | --- | --- |
| `itholds-mcp <folder>` | Nine: the four read tools, `find_gaps`, `add_claim`, `add_premise`, `edit_claim` and `connect_claims` | Yes, at once, one file per call |
| `itholds-mcp --read-only <folder>` | Four read tools: `list_claims`, `read_claim`, `check` and `impact` | Never |
| `itholds-mcp --propose <folder>` | Ten: the four read tools, `find_gaps` and five `propose_*` tools | Never. Returns a token for terminal review |
| `itholds-mcp --review <folder>` | None. Run this yourself in a terminal | One reviewed file after you type the code |

Write tools are annotated `readOnlyHint: false`. `edit_claim` is also `destructiveHint: true` because it replaces text. Configure your client to ask before each call if you want to approve edits. No mode can delete notes or claims, and only reviewed proposals can remove links.

## Trace the boarding sign

| Tool | Arguments | What to look for |
| --- | --- | --- |
| `list_claims` | `{}` | Four claims and one skipped guide |
| `check` | `{}` | Two conflicts, a gap and one claim that holds |
| `read_claim` | `{"id":"notice"}` | The harbor notice supports the sign |
| `impact` | `{"id":"draft"}` | Without the draft, the notice and sign would hold |

These read tools never change the folder in any mode. The server rejects `--write`. [Follow the ferry walkthrough](https://github.com/itholds/itholds/tree/main/sample-vault) to try a manual edit.

## Edit directly

Without a mode flag, each write tool validates the request against the folder, writes one Markdown file atomically and returns the result. Try these against a disposable copy of the sample vault.

| Tool | Example input |
| --- | --- |
| `add_premise` | `{"id":"radio","title":"Radio call","claim":"The captain confirmed West Pier.","to":"sign"}` |
| `edit_claim` | `{"id":"radio","body":"Ask for the call log."}` |
| `add_claim` | `{"id":"log","title":"Call log","claim":"The call log is complete."}` |
| `connect_claims` | `{"from":"log","link":{"type":"descriptive","to":"radio","label":"records"}}` |

Each result contains `applied: true`, the changed `file`, a Markdown `diff`, `verdicts` listing every claim whose state changed and full `before` and `after` engine reports. `after` equals a fresh `check` and the CLI `itholds check <folder> --json`. The same validation and limits as proposals apply (see [Scope and limits](#scope-and-limits)):

- New and edited claims and new links carry `itholdsReview: true`. Changing claim text sets `itholdsAccepted: false`. No tool can accept a claim or create a starting point.
- Frontmatter, unrelated YAML and the body are preserved unless the call replaces them.
- The write fails, and changes nothing, if any Markdown in the folder changed while the write was being checked, or on symlinks, hard links or unsafe YAML.

## Propose changes for review

Use `--propose` when you want to approve every edit yourself. In this mode the server writes nothing and only your terminal can apply a change. With 0.2.0 installed, run this next to the sample vault folder to make a disposable copy.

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

The server still makes no writes. With `--propose` it adds six tools to the four read tools: `find_gaps` and the five `propose_*` tools below. Try each example against the copy, reviewing each proposal separately.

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
4. Call `check` with `{}` and compare with `after`. Request a fresh proposal after any Markdown change. To return to four tools, replace `--propose` with `--read-only` and restart. Removing the flag enables direct edits.

With an `@itholds/cli` release newer than 0.2.0, or a local build, you can review the same token in the browser instead. Run `itholds canvas <folder>`, choose **Review proposal**, paste the token and accept or reject. See [Review agent proposals](https://github.com/itholds/itholds/tree/main/packages/cli#review-agent-proposals).

**Keep the agent away from your terminal, shell and independent file-write tools.** In `--propose` mode MCP has no approval or apply tool. The reviewer requires a TTY. An agent that controls your OS account could operate a terminal or bypass this workflow entirely.

### Scope and limits

- Each proposal targets one note by ID. New files use `<id>.md` at the folder root. Optional `body` replaces the whole body. Edit `title`, `claim` or `body` without changing IDs or joint groups. Changing statement text clears saved acceptance. No tool can grant acceptance.
- Use `supports`, `partly_supports`, `contradicts` or `descriptive` with a label only for the last type. Connect requires an existing target. Disconnect requires one exact match, including any label, and can remove a dangling link. Duplicate additions and ambiguous removals fail.
- New and edited claims and new links carry `itholdsReview: true`. These marks flag content for follow-up and already count in checks. Review truth and starting points independently in Markdown. Removing a link leaves no tombstone.
- Use a backed-up local copy with no concurrent writers. The reviewer checks the folder identity, visible Markdown snapshot and regenerated result, then stages and atomically publishes one file. It rejects symlinks in the scanned tree, hard-linked Markdown and unsafe YAML edits. A racing external writer can still change files between checks and replacement. File ownership, ACLs and extended attributes may change. Linux is tested. After a crash inspect any leftover `.itholds-write.tmp` before retrying.

## Upgrade from 0.1.0

In 0.1.0, `itholds-mcp <folder>` was read-only. In 0.2.0 the same configuration lets the agent write to that folder. Before upgrading, add `"--read-only"` before the folder path in every client entry that should stay read-only, then restart the client. Check with your client's tool list: read-only mode shows exactly `list_claims`, `read_claim`, `check` and `impact`. To stay on 0.1.0 instead, install `@itholds/mcp@0.1.0`. 0.1.0 rejects `--read-only`, so remove the flag if you downgrade.

## Troubleshooting

- **Command missing** — Use the full path printed by `command -v itholds-mcp` as the command. Desktop clients may have a different PATH.
- **Server appears idle** — The process waits for a client handshake over stdio. Pass one directory argument and let the client start it.
- **Usage error** — Pass at most one of `--read-only`, `--propose` or `--review`, followed by exactly one folder.
- **Folder error** — Check the directory permissions and [note format](https://github.com/itholds/itholds/blob/main/packages/engine/SPEC.md). Restart after moving or replacing the folder.

Remove the client entry and run `npm uninstall --global @itholds/mcp`. [Offline installation](https://github.com/itholds/itholds#offline-installation)
