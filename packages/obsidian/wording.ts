import type { Link } from "itholds-engine/graph";
import type { Finding } from "itholds-engine/rules";

export const states = {
  Holds: { label: "Holds", symbol: "✓", shape: "circle" },
  "Doesn't hold": { label: "Doesn't hold", symbol: "×", shape: "octagon" },
  Conflict: { label: "Conflict", symbol: "⇄", shape: "square" },
  Gap: { label: "Gap", symbol: "?", shape: "diamond" },
} satisfies Record<Finding["state"], { label: string; symbol: string; shape: string }>;

const reasons = {
  accepted: "Accepted as a starting point.",
  supported: "Supported by",
  contradicted: "Contradicted by",
  conflict: "Conflicts with",
  unsupported: "No sufficient support.",
  missing: "A required premise is missing.",
  partial: "Partial support alone is insufficient.",
  relies_on_conflict: "Support depends on a conflict.",
};

export const copy = {
  review: "Awaiting review · already included in checks",
  claim: "Claim",
  thisClaim: "This claim",
  edge: (type: string, target: string) => `${type} → ${target}`,
  clear: "Remove itholdsReview or set it to false on each claim or link separately.",
  vault: "Vault summary",
  pending: (count: number) => `Awaiting review · ${count}`,
  issues: (count: number) => `Conflicts, gaps and contradictions · ${count}`,
  missing: "Missing references",
  empty: "All claims hold.",
  absent: (id: string) => `${id} (missing)`,
};

export function explain(finding: Finding) {
  const reason = reasons[finding.reason];
  const groups: { label: string; ids: string[] }[] = [];
  if (finding.state === "Gap") {
    for (const [index, ids] of finding.blocked.entries()) {
      groups.push({ label: index ? "Alternatively, blocked by" : "Blocked by", ids });
    }
    if (finding.partial.length) groups.push({ label: "Partial links from", ids: finding.partial });
  } else if ("by" in finding || "premises" in finding) {
    groups.push({ label: reason, ids: "by" in finding ? finding.by : finding.premises });
    return { reason: "", groups };
  }
  return { reason, groups };
}

export function relationship(link: Link) {
  switch (link.type) {
    case "descriptive": return `Descriptive · ${link.label}`;
    case "supports": return "Supports";
    case "partly_supports": return "Partly supports";
    case "contradicts": return "Contradicts";
  }
}
