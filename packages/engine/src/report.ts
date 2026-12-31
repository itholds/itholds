import { missingReferences } from "./graph";
import type { Notebook } from "./markdown";
import { check, removeClaim, type Finding } from "./rules";

export const stateMeanings = {
  Holds: "Accepted or sufficiently supported under the current starting points.",
  "Doesn't hold": "Contradicted by a claim that holds.",
  Conflict: "Both sides have possible support.",
  Gap: "No sufficient support yet.",
} satisfies Record<Finding["state"], string>;

export const stateGuide = Object.entries(stateMeanings).map(([state, meaning]) => `${state} — ${meaning}`).join("\n");
export const reviewWarning = "Claims and links awaiting review already count in checks of the saved folder.";
export const missingWarning = "Missing references need attention even when all claims hold.";

export function warnings(missing: Notebook["gaps"], awaitingReview: boolean) {
  return {
    ...(missing.length && { missingReferences: missing, missingWarning }),
    ...(awaitingReview && { reviewWarning }),
  };
}

export function report({ graph, pages, skipped, gaps }: Notebook, accepted?: string[], id?: string) {
  const command = id === undefined ? "check" : "impact";
  const impact = id !== undefined ? removeClaim(graph, id, accepted) : undefined;
  const result = impact?.after ?? check(graph, accepted);
  const summary = { total: 0, holds: 0, conflicts: 0, doesntHold: 0, gaps: 0, skipped };
  const claims = Object.entries(result.claims).map(([id, finding]) => {
    summary.total++;
    switch (finding.state) {
      case "Holds": summary.holds++; break;
      case "Conflict": summary.conflicts++; break;
      case "Doesn't hold": summary.doesntHold++; break;
      case "Gap": summary.gaps++; break;
    }
    return { id, file: pages.get(id)!.file, ...finding };
  });
  // Accepted claims can be in conflict, so use the input for the complete list.
  const seeds = accepted ?? graph.filter(c => c.itholdsAccepted).map(c => c.id);
  const startingPoints = [...new Set(seeds)].filter(seed => seed !== id).sort();
  const removed = id !== undefined ? { id, file: pages.get(id)!.file } : null;
  const changes = impact?.changes ?? [];
  const fileFor = (key: string) => pages.get(key)!.file;
  const unreviewed = reviewItems(graph, fileFor);
  const missing = id === undefined ? gaps : missingReferences(graph, fileFor, id);
  return { version: 1, command, summary, startingPoints, claims, removed, changes,
    ...warnings(missing, unreviewed.length > 0),
    ...(unreviewed.length && { unreviewed }) };
}

export function reviewItems(graph: Notebook["graph"], fileFor: (id: string) => string) {
  const unreviewed: { id: string; file: string; linkIndex?: number; type?: string; to?: string }[] = [];
  for (const claim of graph) {
    const source = { id: claim.id, file: fileFor(claim.id) };
    if (claim.itholdsReview) unreviewed.push(source);
    claim.links.forEach(({ itholdsReview, type, to }, linkIndex) => {
      if (itholdsReview) unreviewed.push({
        ...source, linkIndex, type, to: to.status === "resolved" ? to.id : to.missingId,
      });
    });
  }
  return unreviewed;
}
