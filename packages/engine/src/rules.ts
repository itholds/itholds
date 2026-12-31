import { GraphSchema, toClaims, type Graph } from "./graph";
import { supportCycles } from "./cycles";

export type Finding =
  | { state: "Holds"; reason: "accepted" }
  | { state: "Holds"; reason: "supported"; premises: string[] }
  | { state: "Doesn't hold"; reason: "contradicted"; by: string[] }
  | { state: "Conflict"; reason: "conflict"; by: string[] }
  | { state: "Gap"; reason: "unsupported" | "missing" | "partial" | "relies_on_conflict"; blocked: string[][]; partial: string[] };

type Rule = { premises: string[]; target: string };
type Node = {
  rules: Rule[];
  uses: Rule[];
  rivals: Set<string>;
  partial: string[];
};

function compile(graph: Graph) {
  const nodes = new Map<string, Node>();
  const edges = new Map<string, string[]>();
  const missing: { owner: string; type: string; missingId: string }[] = [];
  const claims = toClaims(graph).sort((a, b) => compare(a.id, b.id));
  for (const { id } of claims) {
    nodes.set(id, { rules: [], uses: [], rivals: new Set(), partial: [] });
    edges.set(id, []);
  }
  function add(target: string, premises: string[]) {
    const rule = { target, premises };
    nodes.get(target)!.rules.push(rule);
    for (const id of premises) {
      if (nodes.has(id)) {
        nodes.get(id)!.uses.push(rule);
        edges.get(id)!.push(target);
      } else missing.push({ owner: target, type: "jointSupport", missingId: id });
    }
  }
  for (const { id, links, jointSupport } of claims) {
    for (const { type, to } of links) {
      if (type === "descriptive") continue;
      const node = nodes.get(to);
      if (!node) missing.push({ owner: id, type, missingId: to });
      else if (type === "supports") add(to, [id]);
      else if (type === "contradicts") {
        node.rivals.add(id);
        nodes.get(id)!.rivals.add(to);
      } else node.partial.push(id);
    }
    for (const group of jointSupport ?? []) add(id, group.sort());
  }
  const byRule = (a: Rule, b: Rule) =>
    compare(a.target, b.target) || compare(a.premises.join(","), b.premises.join(","));
  for (const node of nodes.values()) {
    node.rules.sort(byRule);
    node.uses.sort(byRule);
  }
  missing.sort((a, b) => compare(a.owner, b.owner) || compare(a.type, b.type) ||
    compare(a.missingId, b.missingId));
  return { nodes, missing, cycles: supportCycles(edges) };
}

function compare(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function check(graph: Graph, accepted?: readonly string[]) {
  const { nodes, missing, cycles } = compile(graph);
  const startingPoints = accepted ?? graph.filter(c => c.itholdsAccepted).map(c => c.id);
  const seeds = [...new Set(startingPoints)].sort();
  for (const id of seeds) if (!nodes.has(id)) throw Error("Unknown starting point " + id);

  // Rebuild from seeds on every pass. The first proof in queue order
  // always refers to earlier proofs, even inside a supported cycle.
  function derive(attackers: ReadonlySet<string>) {
    const proofs = new Map<string, string[]>();
    const counts = new Map<Rule, number>();
    function offer(id: string, premises: string[]) {
      if (proofs.has(id)) return;
      for (const rival of nodes.get(id)!.rivals) if (attackers.has(rival)) return;
      proofs.set(id, premises);
    }
    for (const id of seeds) offer(id, []);
    for (const id of proofs.keys()) {
      for (const rule of nodes.get(id)!.uses) {
        const count = (counts.get(rule) ?? 0) + 1;
        counts.set(rule, count);
        if (count === rule.premises.length) offer(rule.target, rule.premises);
      }
    }
    return proofs;
  }

  // More attackers can only shrink the closure. Alternate bounds until
  // neither changes. Equal sizes suffice because the bounds are nested.
  let possible = derive(new Set());
  let certain = derive(new Set(possible.keys()));
  while (possible.size !== certain.size) {
    const upper = derive(new Set(certain.keys()));
    if (upper.size === possible.size) break;
    possible = upper;
    const lower = derive(new Set(possible.keys()));
    if (lower.size === certain.size) break;
    certain = lower;
  }

  const contradictions: { from: string; to: string; status: "active" | "pending" | "inactive" }[] = [];
  const claims = new Map<string, Finding>();
  for (const [id, node] of nodes) {
    const rivals = [...node.rivals].sort();
    for (const to of rivals) {
      if (id > to) continue;
      const status = certain.has(id) || certain.has(to) ? "active"
        : possible.has(id) || possible.has(to) ? "pending" : "inactive";
      contradictions.push({ from: id, to, status });
    }
    const proof = certain.get(id);
    if (proof) {
      claims.set(id, proof.length
        ? { state: "Holds", reason: "supported", premises: proof }
        : { state: "Holds", reason: "accepted" });
      continue;
    }
    const by = rivals.filter(a => certain.has(a));
    if (by.length) {
      claims.set(id, { state: "Doesn't hold", reason: "contradicted", by });
      continue;
    }
    const opponents = rivals.filter(a => possible.has(a));
    if (possible.has(id) && opponents.length) {
      claims.set(id, { state: "Conflict", reason: "conflict", by: opponents });
      continue;
    }
    const blocked = node.rules.map(r => r.premises.filter(p => !certain.has(p)));
    const reason = possible.has(id) ? "relies_on_conflict"
      : blocked.some(group => group.some(p => !nodes.has(p))) ? "missing"
      : !blocked.length && node.partial.length ? "partial" : "unsupported";
    claims.set(id, { state: "Gap", reason, blocked, partial: node.partial });
  }
  return { claims: Object.fromEntries(claims), contradictions, cycles, missing };
}

export function removeClaim(graph: Graph, id: string, accepted?: readonly string[]) {
  const before = check(graph, accepted);
  if (!Object.hasOwn(before.claims, id)) throw Error("Unknown claim " + id);
  const input = toClaims(graph);
  const remaining = input.filter(c => c.id !== id);
  const after = check(GraphSchema.parse(remaining), accepted?.filter(a => a !== id));
  const changes = Object.entries(after.claims).flatMap(([key, finding]) => {
    const from = before.claims[key].state;
    return from === finding.state ? [] : [{ id: key, from, to: finding.state }];
  });
  const removed = input.find(c => c.id === id)!;
  const restored = check(GraphSchema.parse([...remaining, removed]), accepted);
  return { before, after, changes, restored };
}

export type Dependency = { id: string; depth: number; joint: boolean };
export type DependencyEdge = { from: string; to: string; premises: string[] };

// Follow the same support rules the checker uses. Upstream claims can supply
// support to `id`, downstream claims can receive support from it. Partial,
// descriptive and contradiction links never carry support, so they are left
// out. A claim in a support cycle with `id` appears on both sides.
export function dependencies(graph: Graph, id: string) {
  const { nodes, cycles } = compile(graph);
  if (!nodes.has(id)) throw Error("Unknown claim " + id);
  function walk(up: boolean) {
    const found = new Map<string, Dependency>([[id, { id, depth: 0, joint: false }]]);
    const edges: DependencyEdge[] = [];
    let frontier = [id];
    for (let depth = 1; frontier.length; depth++) {
      const next: string[] = [];
      for (const at of frontier) {
        const node = nodes.get(at)!;
        for (const rule of up ? node.rules : node.uses) {
          const joint = rule.premises.length > 1;
          const reached = up ? rule.premises.filter(p => nodes.has(p)) : [rule.target];
          for (const other of reached) {
            const from = up ? other : at, to = up ? at : rule.target;
            edges.push({ from, to, premises: rule.premises });
            const seen = found.get(other);
            if (seen) {
              if (seen.depth === depth) seen.joint ||= joint;
              continue;
            }
            found.set(other, { id: other, depth, joint });
            next.push(other);
          }
        }
      }
      frontier = next.sort(compare);
    }
    found.delete(id);
    const unique = new Map(edges.map(e => [e.from + ">" + e.to + ">" + e.premises.join(","), e]));
    return {
      claims: [...found.values()].sort((a, b) => a.depth - b.depth || compare(a.id, b.id)),
      edges: [...unique.values()].sort((a, b) => compare(a.from, b.from) || compare(a.to, b.to) ||
        compare(a.premises.join(","), b.premises.join(","))),
    };
  }
  const upstream = walk(true), downstream = walk(false);
  const cycle = cycles.find(group => group.includes(id)) ?? [];
  return { id, upstream: upstream.claims, downstream: downstream.claims,
    edges: { upstream: upstream.edges, downstream: downstream.edges }, cycle };
}
