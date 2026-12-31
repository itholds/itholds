import { expect, test } from "bun:test";
import { GraphSchema } from "itholds-engine/graph";
import { removeClaim } from "itholds-engine/rules";
import { explore, note, sample } from "../app/model";

test("the sample traces joint support and previews withdrawal", () => {
  const before = structuredClone(sample.notes);
  const a01 = explore(sample.notes, "A01", true);
  expect(a01.roles).toEqual({ A01: "source", A03: "downstream" });
  expect(a01.downstream).toEqual([{ id: "A03", depth: 1, joint: true }]);
  expect(a01.wires).toEqual({ "A01>A03": "downstream" });
  expect(a01.changes).toEqual([
    { id: "A03", from: "Holds", to: "Gap" },
    { id: "A04", from: "Doesn't hold", to: "Gap" },
  ]);
  const graph = GraphSchema.parse(sample.notes.map((n) => n.claim));
  expect(a01.changes).toEqual(removeClaim(graph, "A01").changes);
  // Partial support never counts as a dependency.
  expect(explore(sample.notes, "A03", false)).toMatchObject({
    upstream: [
      { id: "A01", depth: 1, joint: true },
      { id: "A02", depth: 1, joint: true },
    ],
    downstream: [],
    changes: undefined,
  });
  expect(sample.notes).toEqual(before);
});

test("cycle members are marked once", () => {
  const notes = [
    note("a", "A", "", { links: [{ type: "supports", to: "b" }] }),
    note("b", "B", "", { links: [{ type: "supports", to: "a" }, { type: "supports", to: "c" }] }),
    note("c", "C"),
  ];
  const found = explore(notes, "a", false);
  expect(found.roles).toEqual({ a: "source", b: "cycle", c: "downstream" });
  expect(found.cycle).toEqual(["a", "b"]);
});
