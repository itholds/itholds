// Iterative Kosaraju traversal keeps long chains off the call stack.
export function supportCycles(edges: Map<string, string[]>): string[][] {
  const reverse = new Map<string, string[]>();
  for (const id of edges.keys()) reverse.set(id, []);
  for (const [id, targets] of edges)
    for (const target of targets) reverse.get(target)!.push(id);

  const seen = new Set<string>();
  const finished: string[] = [];
  for (const root of edges.keys()) {
    if (seen.has(root)) continue;
    seen.add(root);
    const stack = [{ id: root, next: 0 }];
    while (stack.length) {
      const frame = stack.at(-1)!;
      const child = edges.get(frame.id)![frame.next++];
      if (child === undefined) {
        finished.push(frame.id);
        stack.pop();
      } else if (!seen.has(child)) {
        seen.add(child);
        stack.push({ id: child, next: 0 });
      }
    }
  }

  const cycles: string[][] = [];
  while (finished.length) {
    const root = finished.pop()!;
    if (!seen.delete(root)) continue;
    const group = [root];
    for (const id of group)
      for (const parent of reverse.get(id)!)
        if (seen.delete(parent)) group.push(parent);
    if (group.length > 1 || edges.get(root)!.includes(root)) cycles.push(group.sort());
  }
  return cycles.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
}
