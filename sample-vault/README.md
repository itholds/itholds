# Which way to the noon ferry?

You’re painting a sign for the fictional port of Bellshoal. Two timetables disagree. Can you settle where passengers should board without changing the fare?

## 1. Check the vault

No account is required. Work in a copy of just this folder so other notes won’t affect the check. This walkthrough was tested on Linux. macOS and Windows are unverified. Choose one way to follow along.

**From the repository with Bun 1.4.5** — Run these commands at the repository root. Keep the terminal open so you can reuse `$vault`. The printed path is the folder to edit.

```sh
bun install --frozen-lockfile --ignore-scripts
vault=$(mktemp -d)
cp sample-vault/*.md "$vault/"
echo "$vault"
bun packages/cli/cli.ts check "$vault" --json
```

**Installed CLI** — Open a terminal in your copy and run `itholds check . --json`.

**Obsidian** — Open the copy as a vault, enable the Itholds plugin and run **Itholds: Open claims** from the command palette. Open **sign.md** and follow **Harbor notice** under **Blocked by**, then **Draft timetable** under **Conflicts with**. The vault summary lists three findings. Open **fare.md** to see the claim that holds.

**MCP** — Start the read-only Itholds server with the absolute path to the copy as its notes folder. Call `check` with `{}` to use the saved starting points. In the report, look for `sign` and its blocked support. Call `read_claim` with `{"id":"notice"}` and then `{"id":"draft"}` to inspect the two outgoing links.

Expect four claims. The CLI and MCP reports count this guide as one skipped note. The state names and rules are provisional. **Holds** describes support given your starting points. Itholds cannot tell which timetable is correct.

## 2. Trace the gap

Start at the [boarding sign](sign.md). Its only support comes from the [harbor notice](notice.md), which conflicts with the [draft timetable](draft.md). Look at the YAML at the top of each file. Use source mode in Obsidian.

- The draft’s `contradicts` link counts in both directions. Both departure points are accepted, so both claims show **Conflict**.
- The notice’s `supports` link can’t establish the sign while the notice is in conflict. The sign shows **Gap**.
- The [ticket price](fare.md) is an independent starting point. It **Holds**.

The checker reads relationships from the YAML. Links in the prose only help you navigate.

## 3. Change one starting point and recheck

The harbor master moved the sailing. Keep the draft for reference. In **draft.md** alone, change `itholdsAccepted: true` to `itholdsAccepted: false` and save. Repeat the last Bun command, rerun the installed CLI command, call MCP `check` with `{}`, or let the Obsidian pane refresh and reopen **sign.md**.

| Claim | Before | After | Why after the edit |
| --- | --- | --- | --- |
| draft | Conflict | Doesn't hold | The notice contradicts it. |
| notice | Conflict | Holds | It remains an accepted starting point. |
| sign | Gap | Holds | The notice now supports it. |
| fare | Holds | Holds | Neither timetable affects the price. |

Point the arrow toward **West Pier**. The remaining finding records the outdated draft. To replay the exercise, change its flag back to `true`.
