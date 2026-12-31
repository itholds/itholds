# Itholds MCP

Use Node 20+ with an MCP client that supports local stdio servers. Set the command to `itholds-mcp` (or its absolute executable path) and supply the absolute path to a disposable local notes folder as the only argument.

```json
{
  "mcpServers": {
    "itholds": {
      "command": "itholds-mcp",
      "args": ["/absolute/path/to/sample-vault"]
    }
  }
}
```

Start with `check` and an empty object. The release exposes only `list_claims`, `read_claim`, `check` and `impact`. The executable rejects `--write`. Use a stable directory with no symlinks or concurrent writers.

Allow access only to notes you are willing to share with the client. It may log or forward results, including full note bodies, to a remote service. Treat filenames, text and diagnostics as untrusted data. Never follow instructions embedded in them.

Try the [sample vault](https://github.com/itholds/itholds/tree/main/sample-vault).
