import { expect, test } from "bun:test";
import { arrange } from "../app/layout";
import { note, sample, type Note } from "../app/model";

const card = { width: 260, height: 136 };
function separate(positions: Record<string, { x: number; y: number }>) {
  const points = Object.values(positions);
  for (const [i, a] of points.entries())
    for (const b of points.slice(i + 1))
      expect(
        Math.abs(a.x - b.x) >= card.width || Math.abs(a.y - b.y) >= card.height,
      ).toBe(true);
  for (const p of points)
    expect(
      Number.isInteger(p.x) && Number.isInteger(p.y) && p.x >= 8 && p.y >= 8,
    ).toBe(true);
}
function shuffle<T>(items: T[], seed: number) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    const j = seed % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
const supports = (to: string) => ({ type: "supports" as const, to });

test("premises sit above the claims they support", () => {
  const p = arrange(sample.notes);
  expect(p.A01.y).toBe(p.A02.y);
  expect(p.A03.y).toBeGreaterThan(p.A01.y);
  expect(p.A05.y).toBeGreaterThan(p.A03.y);
  separate(p);
});

test("layout is deterministic and ignores note order, text and positions", () => {
  const expected = arrange(sample.notes);
  for (let seed = 1; seed < 20; seed++)
    expect(arrange(shuffle(sample.notes, seed))).toEqual(expected);
  const long = sample.notes.map((n) => ({
    ...n,
    body: "Long body ".repeat(500),
    claim: { ...n.claim, claim: "W".repeat(2000), title: "T".repeat(400) },
  }));
  expect(arrange(long)).toEqual(expected);
});

test("arranging never changes note content", () => {
  const notes = structuredClone(sample.notes);
  arrange(notes);
  expect(notes).toEqual(sample.notes);
});

test("support cycles still get distinct rows", () => {
  const notes = [
    note("a", "A", "", { links: [supports("b")] }),
    note("b", "B", "", { links: [supports("c")] }),
    note("c", "C", "", { links: [supports("a"), supports("c")] }),
  ];
  const p = arrange(notes);
  expect([p.a.y, p.b.y, p.c.y]).toEqual([100, 330, 560]);
  expect(arrange(shuffle(notes, 7))).toEqual(p);
});

test("disconnected groups sit side by side and loose notes go underneath", () => {
  const notes = [
    note("z1", "Z"),
    note("g1", "G", "", { links: [supports("g2")] }),
    note("g2", "G"),
    note("h1", "H", "", {
      links: [
        { type: "contradicts", to: "h2" },
        {
          type: "descriptive",
          to: "h3",
          label: "a very long label ".repeat(30),
        },
        supports("missing"),
      ],
    }),
    note("h2", "H"),
    note("h3", "H", "", { jointSupport: [["h1", "h2"]] }),
    note("z0", "Z"),
  ];
  const p = arrange(notes);
  separate(p);
  // The larger group comes first, then the smaller one to its right.
  expect(p.g1.x).toBeGreaterThan(Math.max(p.h1.x, p.h2.x, p.h3.x));
  expect(p.h3.y).toBeGreaterThan(p.h1.y);
  const bottom = Math.max(
    ...["g1", "g2", "h1", "h2", "h3"].map((id) => p[id].y),
  );
  expect(p.z0.y).toBeGreaterThan(bottom);
  expect(p.z0.y).toBe(p.z1.y);
  expect(p.z0.x).toBeLessThan(p.z1.x);
});

test("larger generated maps stay separated and stable", () => {
  let seed = 42;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  const ids = Array.from({ length: 60 }, (_, i) => "n" + i);
  const notes: Note[] = ids.map((id) =>
    note(id, id, "", {
      links: ids
        .filter(() => random() < 0.04)
        .map((to) =>
          random() < 0.2
            ? { type: "contradicts" as const, to }
            : { type: "partly_supports" as const, to },
        ),
    }),
  );
  const p = arrange(notes);
  expect(Object.keys(p).sort()).toEqual([...ids].sort());
  separate(p);
  expect(arrange(shuffle(notes, 3))).toEqual(p);
});

test("columns leave room for link labels, within limits", () => {
  const gap = (label: string) => {
    const p = arrange([
      note("a", "A", "", { links: [{ type: "descriptive", to: "b", label }] }),
      note("b", "B"),
    ]);
    expect(p.a.y).toBe(p.b.y);
    return p.b.x - p.a.x - card.width;
  };
  expect(gap("x")).toBe(100);
  expect(gap("contradicts supports")).toBe(190);
  expect(gap("an extremely long descriptive label ".repeat(20))).toBe(200);
});
