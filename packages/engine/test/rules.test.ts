import { expect, test } from "bun:test";
import { check, formatNote, GraphSchema, parseNote, removeClaim, toClaims, type Link } from "../src";

type Report = ReturnType<typeof check>;
type Case = {
  name: string;
  ids: string[];
  flagged?: string[];
  accepted?: string[];
  links?: [string, Link["type"], string, string?][];
  joint?: Record<string, string[][]>;
  states: Record<string, Report["claims"][string]["state"]>;
  reasons?: Record<string, object>;
  cycles?: string[][];
  contradictions?: Report["contradictions"];
  missing?: Report["missing"];
  remove?: string;
  changes?: ReturnType<typeof removeClaim>["changes"];
  afterMissing?: Report["missing"];
};

const cases: Case[] = await Bun.file(import.meta.dir + "/rules.json").json();
for (const c of cases) test(c.name, () => {
  const graph = GraphSchema.parse(c.ids.map(id => ({
    id, title: id, claim: id,
    ...(c.flagged?.includes(id) && { itholdsAccepted: true }),
    links: (c.links ?? []).filter(([from]) => from === id)
      .map(([, type, to, label]) => ({ type, to, ...(label && { label }) })),
    jointSupport: c.joint?.[id],
  })));
  const input = toClaims(graph);
  const report = check(graph, c.accepted);
  expect(Object.fromEntries(Object.entries(report.claims).map(([id, f]) => [id, f.state]))).toEqual(c.states);
  expect(report.claims).toMatchObject(c.reasons ?? {});
  expect(report.cycles).toEqual(c.cycles ?? []);
  expect(report.contradictions).toEqual(c.contradictions ?? []);
  expect(report.missing).toEqual(c.missing ?? []);
  if (c.remove) {
    const result = removeClaim(graph, c.remove, c.accepted);
    expect(result.before).toEqual(report);
    expect(result.changes).toEqual(c.changes!);
    expect(result.restored).toEqual(report);
    if (c.afterMissing) expect(result.after.missing).toEqual(c.afterMissing);
  }
  expect(toClaims(graph)).toEqual(input);
  // Rewrite every resolved pair in the opposite direction, then in both.
  for (const mutual of [false, true]) {
    const rewritten = toClaims(graph);
    for (const claim of rewritten)
      claim.links = claim.links.filter(l => l.type !== "contradicts" || !c.ids.includes(l.to));
    for (const [a, type, b] of c.links ?? []) {
      if (type !== "contradicts" || !c.ids.includes(b)) continue;
      rewritten.find(x => x.id === b)!.links.push({ type, to: a });
      if (mutual) rewritten.find(x => x.id === a)!.links.push({ type, to: b });
    }
    expect(check(GraphSchema.parse(rewritten), c.accepted)).toEqual(report);
  }
  for (const claim of input.reverse()) {
    claim.links.reverse();
    claim.jointSupport?.reverse().forEach(group => group.reverse());
  }
  expect(JSON.stringify(check(GraphSchema.parse(input), c.accepted?.slice().reverse())))
    .toBe(JSON.stringify(report));
});

test("plain accepted metadata stays inert", () => {
  const note = parseNote(formatNote({ id: "A", title: "A", claim: "A", links: [] },
    "body", "A.md", { accepted: true, tags: ["draft"] }), "A.md");
  const graph = GraphSchema.parse([note.claim]);
  expect(check(graph).claims.A.state).toBe("Gap");
  expect(check(graph, ["A"]).claims.A.reason).toBe("accepted");
  expect(note.extra).toEqual({ accepted: true, tags: ["draft"] });
  expect(() => check(graph, ["X"])).toThrow("Unknown starting point");
  expect(() => removeClaim(graph, "X")).toThrow("Unknown claim");
});

test("Markdown starting points survive graph and note round-trips", () => {
  const source = (field: string) =>
    `---\nid: A\ntitle: A\nclaim: A\nlinks: []\n${field}\n---\nbody`;
  for (const flag of [true, false]) {
    const note = parseNote(source(`itholdsAccepted: ${flag}`));
    expect(note.extra).toEqual({});
    expect(note.claim.itholdsAccepted).toBe(flag);
    const graph = GraphSchema.parse([note.claim]);
    expect(check(graph).claims.A.state).toBe(flag ? "Holds" : "Gap");
    expect(parseNote(formatNote(toClaims(graph)[0], note.body))).toEqual(note);
  }
  expect(() => parseNote(source('itholdsAccepted: "true"'))).toThrow("itholdsAccepted");
  expect(() => parseNote(source("itholdsAcepted: true"))).toThrow("itholdsAccepted");
});

test("self-contradiction is invalid even without a starting point or review", () => {
  for (const itholdsAccepted of [true, false]) {
    const links = [{ type: "contradicts", to: "A", itholdsReview: true }];
    const result = GraphSchema.safeParse([{ id: "A", title: "A", claim: "A", links, itholdsAccepted }]);
    expect(result.error?.issues[0]).toMatchObject({
      path: [0, "links", 0, "to"], message: "Claim A cannot contradict itself",
    });
  }
});
