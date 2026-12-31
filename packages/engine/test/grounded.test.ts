import { expect, test } from "bun:test";
import { check, GraphSchema, type Claim } from "../src";

// Small reference solver. Scan raw links and assign grounded labels directly.
function brute(cards: Claim[]) {
  const ids = cards.map(c => c.id);
  const opposes = (a: Claim, b: Claim) =>
    a.links.some(l => l.type === "contradicts" && l.to === b.id);
  const rivals = (a: Claim) => cards.filter(b => opposes(a, b) || opposes(b, a));
  const supported = (c: Claim, good: Set<string>) => c.itholdsAccepted ||
    cards.some(p => good.has(p.id) && p.links.some(l => l.type === "supports" && l.to === c.id)) ||
    c.jointSupport?.some(group => group.every(id => good.has(id)));

  function reachable(excluded: Set<string>) {
    const reached = new Set<string>();
    for (let pass = 0; pass < ids.length; pass++)
      for (const c of cards)
        if (!excluded.has(c.id) && supported(c, reached)) reached.add(c.id);
    return reached;
  }

  const groundedSupport = reachable(new Set());
  const inside = new Set<string>();
  const outside = new Set<string>();
  for (let pass = 0; pass < ids.length; pass++) {
    for (const c of cards) {
      if (inside.has(c.id) || outside.has(c.id)) continue;
      const attackers = rivals(c).filter(r => groundedSupport.has(r.id));
      if (attackers.some(r => inside.has(r.id))) outside.add(c.id);
      else if (supported(c, inside) && attackers.every(r => outside.has(r.id))) inside.add(c.id);
    }
  }
  const possible = reachable(outside);
  return Object.fromEntries(cards.map(c => [c.id,
    inside.has(c.id) ? "Holds" : outside.has(c.id) ? "Doesn't hold"
      : possible.has(c.id) && rivals(c).some(r => possible.has(r.id)) ? "Conflict" : "Gap",
  ] as const));
}

test("3,000 seeded graphs agree with brute-force grounded labelling", () => {
  let seed = 7;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  for (let trial = 0; trial < 3000; trial++) {
    const ids = Array.from({ length: 1 + Math.floor(random() * 8) }, (_, i) => "c" + i);
    const pick = (list: string[]) => list[Math.floor(random() * list.length)];
    const cards = ids.map((id): Claim => {
      const card: Claim = { id, title: id, claim: id, itholdsAccepted: random() < 0.4, links: [] };
      for (const to of ids) {
        if (random() < 0.15) card.links.push({ type: "supports", to });
        if (random() < 0.12 && to !== id) card.links.push({ type: "contradicts", to });
      }
      if (ids.length > 1 && random() < 0.15) {
        const a = pick(ids);
        card.jointSupport = [[a, pick(ids.filter(b => b !== a))]];
      }
      return card;
    });
    const { claims } = check(GraphSchema.parse(cards));
    expect(Object.fromEntries(ids.map(id => [id, claims[id].state])), "trial " + trial).toEqual(brute(cards));
    for (const c of cards) if (c.itholdsAccepted) expect(claims[c.id].state).not.toBe("Gap");
  }
});
