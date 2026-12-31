import { expect, test } from "bun:test";
import { dependencies, GraphSchema, type Claim } from "../src";

const claim = (id: string, fields: Partial<Claim> = {}): Claim =>
  ({ id, title: id, claim: id, links: [], ...fields });

test("upstream and downstream follow full and joint support only", () => {
  const graph = GraphSchema.parse([
    claim("A", { links: [{ type: "supports", to: "C" }] }),
    claim("B", { links: [{ type: "partly_supports", to: "C" }, { type: "contradicts", to: "E" }] }),
    claim("C", { jointSupport: [["A", "D"]], links: [{ type: "supports", to: "E" }, { type: "descriptive", to: "F", label: "see" }] }),
    claim("D"),
    claim("E", { jointSupport: [["C", "X"]] }),
    claim("F"),
  ]);
  const c = dependencies(graph, "C");
  expect(c.upstream).toEqual([
    { id: "A", depth: 1, joint: true },
    { id: "D", depth: 1, joint: true },
  ]);
  expect(c.downstream).toEqual([{ id: "E", depth: 1, joint: true }]);
  expect(c.edges.upstream).toEqual([
    { from: "A", to: "C", premises: ["A"] },
    { from: "A", to: "C", premises: ["A", "D"] },
    { from: "D", to: "C", premises: ["A", "D"] },
  ]);
  expect(c.edges.downstream).toEqual([
    { from: "C", to: "E", premises: ["C"] },
    { from: "C", to: "E", premises: ["C", "X"] },
  ]);
  expect(c.cycle).toEqual([]);
  expect(dependencies(graph, "A").downstream.map(d => [d.id, d.depth])).toEqual([["C", 1], ["E", 2]]);
  expect(dependencies(graph, "B")).toMatchObject({ upstream: [], downstream: [] });
  expect(() => dependencies(graph, "X")).toThrow("Unknown claim X");
});

test("support cycles appear on both sides and terminate", () => {
  const graph = GraphSchema.parse([
    claim("A", { links: [{ type: "supports", to: "B" }] }),
    claim("B", { links: [{ type: "supports", to: "C" }] }),
    claim("C", { links: [{ type: "supports", to: "A" }, { type: "supports", to: "D" }] }),
    claim("D"),
    claim("S", { links: [{ type: "supports", to: "S" }] }),
  ]);
  const a = dependencies(graph, "A");
  expect(a.cycle).toEqual(["A", "B", "C"]);
  expect(a.upstream.map(d => d.id)).toEqual(["C", "B"]);
  expect(a.downstream.map(d => d.id)).toEqual(["B", "C", "D"]);
  expect(dependencies(graph, "D").upstream.map(d => d.id)).toEqual(["C", "B", "A"]);
  const s = dependencies(graph, "S");
  expect(s).toMatchObject({ cycle: ["S"], upstream: [], downstream: [] });
  expect(s.edges.upstream).toEqual([{ from: "S", to: "S", premises: ["S"] }]);
});

test("long chains stay off the call stack", () => {
  const n = 20000;
  const graph = GraphSchema.parse(Array.from({ length: n }, (_, i) =>
    claim("n" + i, { links: i + 1 < n ? [{ type: "supports", to: "n" + (i + 1) }] : [] })));
  expect(dependencies(graph, "n0").downstream).toHaveLength(n - 1);
});
