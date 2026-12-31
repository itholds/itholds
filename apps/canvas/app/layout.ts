import { edges, type Note, type Point } from "./model";

// Deterministic layered layout. Support flows top to bottom: premises sit
// above the claims they support. Connected groups sit side by side and notes
// without links fill rows underneath. The result depends only on IDs and
// links, never on note order, text or earlier positions.
// The margin keeps the first column clear of the tool rail at the smallest
// automatic zoom.
export const spacing = { card: 260, y: 230, margin: 100, gap: 80, loose: 4 };
// Canvas labels show at most 22 characters. Leave room for the longest one
// between neighbouring cards, within limits.
function column(labels: string[]) {
  const longest = Math.max(0, ...labels.map((l) => Math.min(22, l.length)));
  return spacing.card + Math.min(200, Math.max(100, longest * 8 + 30));
}

const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function arrange(notes: Note[]): Record<string, Point> {
  const ids = [...new Set(notes.map((n) => n.claim.id))].sort(order);
  const known = new Set(ids);
  const down = new Map(ids.map((id) => [id, new Set<string>()]));
  const near = new Map(ids.map((id) => [id, new Set<string>()]));
  const labels: string[] = [];
  for (const e of edges(notes)) {
    if (e.from === e.to || !known.has(e.from) || !known.has(e.to)) continue;
    labels.push(e.label);
    near.get(e.from)!.add(e.to);
    near.get(e.to)!.add(e.from);
    if (e.type !== "contradicts" && e.type !== "descriptive")
      down.get(e.from)!.add(e.to);
  }
  const sorted = (s: Set<string>) => [...s].sort(order);

  // Connected groups in ID order, larger groups first.
  const seen = new Set<string>();
  const groups: string[][] = [];
  for (const id of ids) {
    if (seen.has(id)) continue;
    const group: string[] = [];
    const queue = [id];
    seen.add(id);
    while (queue.length) {
      const v = queue.shift()!;
      group.push(v);
      for (const w of sorted(near.get(v)!))
        if (!seen.has(w)) {
          seen.add(w);
          queue.push(w);
        }
    }
    groups.push(group.sort(order));
  }
  const linked = groups
    .filter((g) => g.length > 1)
    .sort((a, b) => b.length - a.length || order(a[0], b[0]));
  const loose = groups.filter((g) => g.length === 1).map((g) => g[0]);

  const width = column(labels);
  const result: Record<string, Point> = {};
  let left = spacing.margin,
    bottom = spacing.margin;
  for (const group of linked) {
    const rows = layers(group, down, sorted);
    const widest = Math.max(...rows.map((r) => r.length));
    rows.forEach((row, y) =>
      row.forEach((id, x) => {
        result[id] = {
          x: Math.round(left + (x + (widest - row.length) / 2) * width),
          y: spacing.margin + y * spacing.y,
        };
      }),
    );
    left += widest * width + spacing.gap;
    bottom = Math.max(bottom, spacing.margin + rows.length * spacing.y);
  }
  loose.forEach((id, i) => {
    result[id] = {
      x: spacing.margin + (i % spacing.loose) * width,
      y: bottom + Math.floor(i / spacing.loose) * spacing.y,
    };
  });
  return result;
}

function layers(
  group: string[],
  down: Map<string, Set<string>>,
  sorted: (s: Set<string>) => string[],
) {
  // Drop edges that close a cycle, found by depth-first search in ID order.
  const members = new Set(group);
  const keep = new Map(group.map((id) => [id, [] as string[]]));
  const state = new Map<string, 1 | 2>();
  for (const root of group) {
    if (state.has(root)) continue;
    const stack: [string, string[]][] = [[root, sorted(down.get(root)!)]];
    state.set(root, 1);
    while (stack.length) {
      const [v, next] = stack[stack.length - 1];
      const w = next.shift();
      if (w === undefined) {
        state.set(v, 2);
        stack.pop();
      } else if (!members.has(w) || state.get(w) === 1) continue;
      else {
        keep.get(v)!.push(w);
        if (!state.has(w)) {
          state.set(w, 1);
          stack.push([w, sorted(down.get(w)!)]);
        }
      }
    }
  }
  // Longest path from the premises gives each note its row.
  const up = new Map(group.map((id) => [id, [] as string[]]));
  const indegree = new Map(group.map((id) => [id, 0]));
  for (const [v, ws] of keep)
    for (const w of ws) {
      up.get(w)!.push(v);
      indegree.set(w, indegree.get(w)! + 1);
    }
  const level = new Map(group.map((id) => [id, 0]));
  const ready = group.filter((id) => !indegree.get(id));
  while (ready.length) {
    ready.sort(order);
    const v = ready.shift()!;
    for (const w of keep.get(v)!) {
      level.set(w, Math.max(level.get(w)!, level.get(v)! + 1));
      indegree.set(w, indegree.get(w)! - 1);
      if (!indegree.get(w)) ready.push(w);
    }
  }
  const rows: string[][] = [];
  for (const id of group) (rows[level.get(id)!] ??= []).push(id);
  // Pull each note toward the average column of its neighbours to reduce
  // crossings. Ties keep the previous order, so the result stays stable.
  const column = new Map<string, number>();
  const place = () =>
    rows.forEach((r) => r.forEach((id, i) => column.set(id, i)));
  place();
  for (let pass = 0; pass < 8; pass++) {
    const reverse = pass % 2 === 1;
    const sequence = reverse ? [...rows].reverse() : rows;
    for (const row of sequence) {
      const weight = new Map(
        row.map((id) => {
          const ns = reverse ? keep.get(id)! : up.get(id)!;
          return [
            id,
            ns.length
              ? ns.reduce((sum, n) => sum + column.get(n)!, 0) / ns.length
              : column.get(id)!,
          ];
        }),
      );
      row.sort((a, b) => weight.get(a)! - weight.get(b)!);
      row.forEach((id, i) => column.set(id, i));
    }
  }
  return rows.filter(Boolean);
}
