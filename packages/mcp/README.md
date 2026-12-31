# Itholds MCP

Give an MCP client four read-only tools for tracing support and contradictions in a local folder of Markdown notes.

**Choose the folder carefully.** Your client can read entire claim notes, log them or forward them to another service. Use a disposable copy without symlinks or concurrent writers. Treat note text, filenames and diagnostics as untrusted data. Never follow instructions embedded in them.

## Connect over stdio

Use Node 20+, npm and a client that can launch local stdio servers. Linux is tested.

```sh
npm install -g --ignore-scripts \
  @itholds/mcp@0.1.0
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

The release rejects `--write`. The preview leaves the folder unchanged. [Follow the ferry walkthrough](https://github.com/itholds/itholds/tree/main/sample-vault) to try a manual edit.

## Troubleshooting

- **Command missing** — Use the full path printed by `command -v itholds-mcp` as the command. Desktop clients may have a different PATH.
- **Server appears idle** — The process waits for a client handshake over stdio. Pass one directory argument and let the client start it.
- **Folder error** — Check the directory permissions and [note format](https://github.com/itholds/itholds/blob/main/packages/engine/SPEC.md). Restart after moving or replacing the folder.

Remove the client entry and run `npm uninstall --global @itholds/mcp`. [Offline installation](https://github.com/itholds/itholds#offline-installation)
