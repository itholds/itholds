# Itholds note format, draft 5

This draft describes the implemented Markdown format. The version belongs to
this document. The adapter neither requires nor interprets a version field.

## Writing one statement per note

Give each statement you want to check independently its own Markdown file.
Write the assertion in `claim` and use `title` for a short name. The adapter
checks that both strings contain non-whitespace text. It cannot tell whether
a sentence combines several assertions. Put context and quotations in the
body. Split out any premise you want to reference or challenge separately.

Choose an ID once. Link by ID, with no filename, backlink or index required.
Renaming a file or changing a title leaves references intact. Changing an ID
requires updating both incoming links and joint premise lists by hand.

- To take a premise as given for the default check, mark its note
  `itholdsAccepted: true`. An empty `links` list alone does not do this.
- To give one sufficient reason, put a `supports` link on the reason.
- To require several reasons together, put their IDs in one `jointSupport`
  group on the conclusion. Adding individual `supports` links as well
  would let each of those reasons suffice alone.

## Graph

Graph input is an array of claims. Each claim owns its outgoing links. A link goes
from the containing claim to the claim identified by `to`. Only `contradicts` has symmetric meaning. Array order has no logical meaning. A graph may be empty.

| Required field | Meaning |
| --- | --- |
| `id` | Unique, case-sensitive string matching `^[A-Za-z0-9][A-Za-z0-9_-]*$`. Choose once and retain through edits, moves and renames. Quote numeric IDs in YAML. |
| `title` | Nonblank display text. Titles may repeat. |
| `claim` | Nonblank statement under discussion. |
| `links` | Array of outgoing links, possibly `[]`. |

Every link has a `type` and a `to` ID.

| Type | Meaning of an edge from A to B |
| --- | --- |
| `supports` | If A holds, it supplies sufficient support for B by itself. Opposition can still block B. |
| `partly_supports` | A offers limited support for B. Partial links never add up to full support. |
| `contradicts` | A and B must be distinct. They are incompatible. Either note can record the link. |
| `descriptive` | A has the stated relationship to B. Requires a nonblank `label` string. Has no logical effect, regardless of the label. |

Only descriptive links accept a label. A claim cannot contradict itself.
Remove or retarget any such link before loading older notes. Other self-links,
parallel links, repeats and cycles are retained. Parsing runs no inference.
Checking counts repeated and reciprocal contradictions once per unordered
pair. See [checking rules](RULES.md) for details.

## Review marks

A claim and each individual link can independently carry the optional boolean
`itholdsReview`. Only `true` means unreviewed. Review marks have no effect on
inference, starting points or link resolution. Export preserves explicit false.

```yaml
itholdsReview: true
links:
  - type: supports
    to: wet
    itholdsReview: true
```

After reviewing the claim, delete the top-level `itholdsReview` key or set it
to `false`. Review each link separately by doing the same inside its mapping.
For inline mappings, remove the adjacent comma too. Keep `itholdsAccepted`
unchanged unless you also intend to change the starting points.

**Migration from draft 4.** Existing claims and links need no marks. Move any
unrelated extra metadata named `itholdsReview` (including case variants and
near spellings) under another key before loading or exporting. Update readers
before writing marked links, since older strict link schemas reject new keys.

## Starting points

The optional claim field `itholdsAccepted` takes a boolean. Only `true`
makes the claim a default starting point. A claim with `false` or no flag
can still hold through support. Export preserves explicit `false` and
leaves absent flags out. A starting point either holds or is in Conflict.

If every reference resolves but every claim shows **Gap**, check the
starting points first. With no accepted claims, the default check has
no way to establish the first premise, even in a fully linked map.
To try a candidate set without editing any notes, pass its IDs to
`check(graph, ids)`. This replaces the default set for that run only.
Choose starting points on their merits. The adapter never infers them
from link direction or the absence of incoming support.

**Migration from draft 2.** Before loading older notes, review top-level
`itholdsAccepted` keys. A previous metadata value of `true` now changes
the default check, and non-booleans such as `"true"` fail validation.
Move unrelated values, case variants and near spellings under a separate
key such as `metadata: { itholdsAccepted: true }`. Do the same in saved
page extras before export. Plain `accepted` remains inert page metadata.

## Joint premises

The optional `jointSupport` field lives on the conclusion. Each inner list
is one set of premises that gives support only together. For example, in
claim C's frontmatter write

```yaml
jointSupport:
  - [A, B]
  - [D, E, F]
```

A and B jointly support C. D, E and F form a separate argument for C.
Neither group implies any individual support edge. An independent reason
would use a normal outgoing `supports` link to C on the reason's note.
Each group needs at least two distinct IDs with no repetition. Preserve
order for editing. An empty outer list and an absent field both mean no groups.
A missing member stays in its group.

This placement keeps each argument editable on one page and avoids repeating
the conclusion ID. Group IDs on outgoing links would spread one edit across
several notes. A separate argument note would add a new entity and ID.
A single flat list would prevent multiple independent groups.

## Validation and resolution

The source of truth is the Zod definition in [graph.ts](src/graph.ts).
`Claim` and `Link` describe input with string IDs. `GraphSchema.parse` checks
structure and unique claim IDs, then produces a branded `Graph`. Every
`links[].to` and every joint premise becomes a discriminated reference

```ts
type Reference =
  | { status: "resolved"; id: string }
  | { status: "missing"; missingId: string };
```

Resolution is a snapshot. To edit, call `toClaims(graph)`, change the input
and parse again. The exported JSON Schema (draft 2020-12) describes input
structure. Unique claim IDs, distinct IDs per group and rejection of self-contradictions require runtime checks.

## Markdown adapter

Use UTF-8 files without a BOM. `load` scans lowercase `.md` files recursively.
It counts notes without frontmatter or without any top-level `claim`, `links`,
`jointSupport` or `itholdsAccepted` key as `skipped`. An ID or title alone is
ordinary metadata. Even `itholdsReview` alone does not select a note.
The four detection keys are exact and case-sensitive. Spelling checks run
only after selection, so a note with only misspelled detection keys can be
skipped. Skipped notes are absent from exports. Broken YAML and
unterminated frontmatter still fail the load. `parseNote` always requires a claim.
Skip dot-prefixed files and directories at every depth, including .obsidian,
before checking for symlinks. Other files are ignored and excluded from
exports. Visible symlinks are rejected.
Paths are relative, slash-separated and independent of IDs. For export use
ordinary non-hidden path components without colons, backslashes, NUL, dot or dot-dot
segments. Avoid names that collide on the destination filesystem.

Save this synthetic note as `weather.md`.

```markdown
---
id: "rain"
title: "Rain"
claim: "It rained overnight."
links:
  - type: "supports"
    to: "wet"
itholdsAccepted: true
---
The gauge recorded 4 mm.
```

Loading just this file returns one missing reference to `wet`. Add
`garden/path.md` to resolve it.

```markdown
---
id: wet
title: Wet ground
claim: The ground is wet.
links: []
---
```

With both files present, the default check reports **Holds** for both
claims. Remove `itholdsAccepted` from the rain note and both show **Gap**
even though every ID still resolves. A checker verdict and a missing
reference are separate diagnostics.

The opening and closing
`---` occupy lines by themselves with LF or CRLF. The first line must be the
opening fence. A closing fence at EOF means an empty body. Between the fences
use one YAML 1.2 mapping with the claim fields. Use string keys and
quote ambiguous values. Comments, aliases, anchors, explicit tags and directives
are unsupported. Everything after the closing line is opaque body text,
including headings, blank lines, embedded links, horizontal rules, combining
characters and final whitespace. No Markdown parsing or normalization occurs.

`load` walks in sorted relative path order and returns the validated graph
plus a separate ID-to-page map holding paths and bodies. The graph has no
dependency on these pages. `save` validates and renders before creating a fresh
destination. It preserves link order and body bytes, and rewrites frontmatter
in schema order with LF, double-quoted string values and fixed indentation.
YAML presentation such as original quoting and spacing is discarded.
Exports require exactly one page per ID. No IDs are generated or rewritten.

## Extra frontmatter

The adapter separates the seven exact claim keys from other top-level keys.
For example, `tags: [research]` and `aliases: ["Early draft"]` live in
`Page.extra` and survive export. Extras accept JSON-compatible YAML values
with string keys and finite JavaScript numbers. Quote precision-sensitive
values. Unsafe integers are rejected. Export checks that the extra values
round-trip. YAML anchors and alias syntax remain unsupported. The ordinary
field named `aliases` is fine.

Case variants of reserved keys are errors. After lowercasing, a single
insertion, deletion, substitution or adjacent swap from `title`, `claim`,
`links`, `jointSupport`, `itholdsReview` or `itholdsAccepted` also produces an error with a suggestion, even
when the correctly spelled field exists. Examples include `titel`, `cliam`
and `linkz`. The two-letter `id` only gets the case check to avoid reserving
many short keys. Missing required keys still fail. This heuristic can flag
legitimate keys like `titles` and miss more distant mistakes. Nest colliding
metadata under another key. Inside links all unknown fields are errors.
Standalone graph input remains strict.

## Errors and gaps

Malformed UTF-8 and YAML syntax errors fail loading even before ordinary
notes can be skipped. For selected notes, missing required fields, invalid
values, unexpected link fields and YAML warnings also fail loading.
Duplicate YAML keys are errors. File errors identify the
path and problem. Parsing stops at the first invalid note. Once notes parse,
duplicate IDs fail with both paths. Standalone graph errors use array indices.

Missing IDs allow the map to load. Each occurrence adds an entry to
`Notebook.gaps`, for example
`{ file: "C.md", claimId: "C", missingId: "B", path: "jointSupport.0.1" }`.
The claim ID always names the containing note. Paths use zero-based indices.
Links use paths like `links.0.to`. Export preserves missing IDs. Reloading
recomputes gaps from the available claims. No automatic deletion occurs. Save rejects duplicate paths and existing destinations.
An I/O failure may leave a partial new directory. Files are created exclusively.
Single-note helpers validate local fields only.

These cases use the two files above. Start from the intact pair for each edit.

| Edit | Adapter result | Repair |
| --- | --- | --- |
| Rename `title` to `titel` in `weather.md` | Load fails with `weather.md: unexpected field "titel", did you mean "title"?` | Restore `title`. |
| Change the link target to `wet ground` | Load fails at `links[0].to` in `weather.md` because spaces are invalid in IDs. | Use the target's ID `wet`. |
| Copy `weather.md` to `z.md` | Load fails with `z.md: id: duplicate ID rain (first in weather.md)`. | Remove the copy or give a distinct statement a fresh ID. |
| Remove `garden/path.md` | Load succeeds with `{ file: "weather.md", claimId: "rain", missingId: "wet", path: "links.0.to" }`. | Restore the note or edit the link and reload. |

The [adapter tests](test/map.test.ts) cover note detection, diagnostics,
reference repair and export. Run `bun test test/map.test.ts` from
`packages/engine`.
