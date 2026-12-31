#!/usr/bin/env node
import { parseArgs } from "node:util";
import { dependencies, load, report, stateGuide, type Finding } from "itholds-engine";
import { canvas } from "./canvas";
import { version } from "./package.json";

const help = `Usage
  itholds canvas <folder> [--no-open]
  itholds check <folder> [options]
  itholds impact <folder> <id> [options]
  itholds deps <folder> <id> [--json]

Open a local autosaving canvas. Use --no-open to print the private URL only.

deps traces upstream and downstream support and shows any cycle containing the claim.
Use check to evaluate claims or impact to preview removal without editing notes.
  --accept <id>  Replace saved starting points (repeat for multiple IDs)
  --none         Start with no claims accepted
  --strict       Exit 1 for any non-Holds claim or missing reference
  --json         Print a versioned JSON report
  --help         Show this help
  --version      Show the version

${stateGuide}

Exit 0 on success, 2 for usage or input errors.`;

function explain(f: Finding): string {
  switch (f.state) {
    case "Holds": return f.reason === "accepted" ? "accepted" : "supported by " + f.premises.join(", ");
    case "Conflict": return "conflicts with " + f.by.join(", ");
    case "Doesn't hold": return "contradicted by " + f.by.join(", ");
    case "Gap": {
      const reason = {
        unsupported: "no sufficient support", missing: "missing premise",
        partial: "only partial links from " + f.partial.join(", "),
        relies_on_conflict: "depends on a conflict",
      }[f.reason];
      const blocked = f.blocked.map(group => group.join(" + ")).join(" or ");
      return blocked ? reason + " (blocked by " + blocked + ")" : reason;
    }
  }
}

function run() {
  const { values, positionals } = parseArgs({
    args: process.argv.slice(2),
    allowPositionals: true,
    options: {
      "no-open": { type: "boolean" },
      help: { type: "boolean" }, version: { type: "boolean" },
      strict: { type: "boolean" }, json: { type: "boolean" },
      none: { type: "boolean" }, accept: { type: "string", multiple: true },
    },
  });
  if (values.help || values.version) {
    console.log(values.help ? help : version);
    return 0;
  }
  const [command, folder, id] = positionals;
  if (command === "canvas") {
    if (!folder || positionals.length !== 2 || Object.keys(values).some(key => key !== "no-open")) throw Error(help);
    canvas(folder, !!values["no-open"]);
    return 0;
  }
  if (command === "deps") {
    if (!folder || !id || positionals.length !== 3 || Object.keys(values).some(key => key !== "json")) throw Error(help);
    const result = dependencies(load(folder).graph, id);
    if (values.json) {
      console.log(JSON.stringify({ version: 1, command, ...result }));
    } else {
      console.log(`Dependencies of ${id}`);
      for (const [label, claims] of [["Upstream", result.upstream], ["Downstream", result.downstream]] as const) {
        console.log(`${label}: ${claims.length}`);
        for (const claim of claims)
          console.log(`  ${claim.id} (depth ${claim.depth}${claim.joint ? ", joint" : ""})`);
      }
      console.log("Cycle: " + (result.cycle.join(", ") || "none"));
    }
    return 0;
  }
  if (values["no-open"]) throw Error(help);
  if (!folder || !(command === "check" && positionals.length === 2 ||
      command === "impact" && positionals.length === 3 && id)) throw Error(help);
  if (values.none && values.accept) throw Error("Choose either --none or --accept");

  const notebook = load(folder);
  const { pages, skipped } = notebook;
  const result = report(notebook, values.none ? [] : values.accept, id);
  const { summary, startingPoints, claims, removed, changes } = result;
  if (values.json) {
    console.log(JSON.stringify(result));
  } else {
    if (result.reviewWarning) console.log("Warning: " + result.reviewWarning);
    for (const item of result.unreviewed ?? []) {
      const link = item.linkIndex === undefined ? "" : ` links.${item.linkIndex} ${item.type} → ${item.to}`;
      console.log(`Unreviewed: ${item.id} (${item.file})${link}`);
    }
    if (result.missingWarning) console.log("Warning: " + result.missingWarning);
    for (const ref of result.missingReferences ?? [])
      console.log(`Missing reference${removed ? " after removal" : ""}: ${ref.claimId} (${ref.file}) ${ref.path} → ${ref.missingId}`);
    if (removed) console.log(`Without ${id} (${removed.file}) · State changes: ${changes.length}`);
    console.log(`Claims: ${summary.total} · Holds: ${summary.holds} · Conflict: ${summary.conflicts} · Doesn't hold: ${summary.doesntHold} · Gap: ${summary.gaps} · Skipped: ${skipped}`);
    if (!startingPoints.length) console.log("No starting points. Set itholdsAccepted: true in a note or use --accept <id>.");
    if (removed) {
      const findings = new Map(claims.map(claim => [claim.id, claim]));
      for (const change of changes) {
        const finding = findings.get(change.id)!;
        console.log(`${change.id} (${pages.get(change.id)!.file})  ${change.from} → ${change.to} — ${explain(finding)}`);
      }
    } else {
      for (const claim of claims) {
        if (claim.state !== "Holds")
          console.log(`${claim.state}  ${claim.id} (${claim.file}) — ${explain(claim)}`);
      }
    }
  }
  return values.strict && (summary.holds !== summary.total || result.missingReferences?.length) ? 1 : 0;
}

try {
  process.exitCode = run();
} catch (error) {
  console.error("itholds:", error instanceof Error ? error.message : String(error));
  process.exitCode = 2;
}
