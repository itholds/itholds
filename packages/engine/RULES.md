# Checking a graph

Results depend on your starting points. **Holds** means
there is a supported argument consistent with the starting points under
these rules. It says nothing about truth. The checker never interprets text.

`check(graph)` starts from claims marked `itholdsAccepted: true`. With no
marks it starts from nothing. Passing IDs to `check(graph, accepted)`
replaces the marks for one run, including `[]` to start from nothing.
Repeats are harmless and unknown IDs are errors. Acceptance supplies a
defeasible argument. Checking leaves the graph unchanged and ignores
page metadata, including `accepted`.

## Support and conflict

1. For a set S, block every claim joined to a member of S by
   `contradicts` in either direction. A claim cannot contradict itself. Define F(S) by
   starting with unblocked accepted claims and repeatedly adding unblocked conclusions with a full argument.
   A single `supports` source in the set suffices. A joint group needs every
   member in the set. Arguments are alternatives. Stop when nothing can be
   added. Missing premises never enter. Partial links never suffice, even
   together. Descriptive links are ignored.
2. Start with possible P = F(∅) and certain C = F(P). Recompute P = F(C),
   then C = F(P), until stable. Each closure starts fresh. More attackers can
   only remove conclusions, so P shrinks and C grows inside P. On a finite
   graph equality of successive sizes for either bound implies stability.
3. Members of C are in (**Holds**). Claims contradicted by any member
   of C are out (**Doesn't hold**). All remaining claims are undecided.
   An undecided claim in P with at least one opponent in P shows **Conflict**.
   Every other undecided claim shows **Gap**. An accepted claim always
   holds or is in Conflict. An unsupported opponent cannot block it.

For example, if accepted A contradicts accepted B, both show Conflict.
If B alone supports C, C has a Gap. Separate support that holds lets C
hold. If C instead contradicts accepted D, C and D both show Conflict
because both are possible. The same rule applies to a conclusion that
contradicts its own accepted premise.

The in/out/undecided distinction follows grounded labelling based on
[Dung's grounded semantics](https://www.ijcai.org/proceedings/1993/0117.pdf).
Itholds also requires support from starting points.
[ASPIC+](https://arxiv.org/abs/1702.00780) (Definition 1) and
[Argdown](https://argdown.org/syntax/) both treat contradiction as symmetric.
Showing Conflict separately from Gap and giving accepted and derived claims
equal standing are Itholds design choices. Extra arguments confer no priority.

## Reading results

- `claims` maps IDs to states and reasons. Holds shows acceptance or one
  finite proof step. Seed a FIFO queue in ASCII ID order, visit outgoing
  arguments by target then comma-joined sorted premise IDs, and keep the
  first successful proof. Follow its premises to reach starting points.
- Doesn't hold lists every certain opponent in `by`. Conflict lists every
  possible opponent in `by`. IDs are sorted.
- Gaps list the missing or non-holding premises of each argument in
  `blocked` and all partial sources in `partial`. A possible Gap has reason
  `relies_on_conflict`, even through a chain of dependencies. Otherwise
  a missing joint premise gives `missing`, partial links alone give
  `partial`, and all other cases give `unsupported` (no sufficient support).
- `contradictions` lists each resolved pair once in ASCII ID order. The
  smaller ID is `from`, the larger `to`.
  A pair is active if either endpoint holds, pending if neither holds but
  at least one is possible, and inactive otherwise. A pending pair can
  include an unsupported endpoint. Read the findings for individual states.
- `cycles` lists sorted strongly connected components of full support,
  including self-loops and edges from each existing joint member. This is
  structural, even for incomplete groups or externally grounded cycles.
  No cycle can bootstrap a proof.
  `missing` lists unresolved logical references per occurrence. The adapter's
  file diagnostics include descriptive references too. The shared
  `report` returns these as `missingReferences` with a `missingWarning`
  whenever any are present. Impact checks use the remaining graph.
  The `unreviewed` list and `reviewWarning` refer to the saved folder.
  Marked links count immediately under the same rules as reviewed links.
- `removeClaim(graph, id, accepted)` checks before, without the claim and
  its acceptance, then with both restored. Omit the list to use each
  graph's marks. An explicit list stays in effect even if removing the
  claim empties it. Incoming references remain.
  `changes` lists surviving IDs whose state changed. Compare full reports
  for changed reasons or diagnostics. Unknown removal IDs are errors.
- `dependencies(graph, id)` lists `upstream` claims that can supply support
  to `id` and `downstream` claims that can receive support from it. It
  follows the same full and joint support rules, never partial,
  descriptive or contradiction links. Each entry has its shortest `depth`
  and whether a joint group reaches it at that depth. Every member of a
  joint group counts upstream, including members that do not hold.
  Missing premises are left out. Claims in a support cycle with `id`
  appear on both sides, and `cycle` names that cycle from `cycles`.
  `edges` lists the traversed rules. This is structural and ignores
  starting points. Use `removeClaim` for verdict changes.

[JSON cases](test/rules.json) use ID lists, links as source/type/target
tuples with an optional label, and joint groups keyed by conclusion.
`flagged` lists claims with `itholdsAccepted: true`. Omit `accepted` to use
those defaults or supply an array to override them.
Omitted diagnostic arrays mean empty. Reasons are partial assertions.
Every removal requires identical restored output.
