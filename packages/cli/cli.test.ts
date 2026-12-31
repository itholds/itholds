import { afterEach, beforeEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { version } from "./package.json";

let root: string;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), "itholds-")); });
afterEach(() => rmSync(root, { recursive: true, force: true }));

function run(...args: string[]) {
  return spawnSync("node", [join(import.meta.dir, "dist/itholds.cjs"), ...args],
    { encoding: "utf8", env: { ...process.env, NO_COLOR: "1" } });
}

function note(id: string, links = "[]", accepted = false) {
  writeFileSync(join(root, id + ".md"), `---
id: ${id}
title: Example
claim: Example claim
tags: [fieldwork]
aliases: [Draft]
itholdsAccepted: ${accepted}
links: ${links}
---
Body`);
}

test("mixed vault, saved starts and all four states", () => {
  mkdirSync(join(root, ".obsidian"));
  writeFileSync(join(root, ".obsidian/bad.md"), "---\nclaim: [");
  writeFileSync(join(root, "daily.md"), "# Daily");
  note("a", "[{type: contradicts, to: b}]", true);
  note("b", "[]", true);
  note("c", "[{type: contradicts, to: d}]", true);
  note("d");
  note("e");
  const result = run("check", root);
  expect(result.status).toBe(0);
  expect(result.stdout).toContain("Conflict  a (a.md) — conflicts with b");
  expect(result.stdout).toContain("Doesn't hold  d (d.md) — contradicted by c");
  expect(result.stdout).toContain("Gap  e (e.md) — no sufficient support");
  expect(result.stdout).not.toContain("\x1b");
  const strict = run("check", root, "--json", "--strict");
  expect(strict.status).toBe(1);
  expect(JSON.parse(strict.stdout)).toMatchObject({
    version: 1, command: "check", startingPoints: ["a", "b", "c"], removed: null, changes: [],
    summary: { total: 5, holds: 1, conflicts: 2, doesntHold: 1, gaps: 1, skipped: 1 },
  });
});

function snapshot() {
  return readdirSync(root).map(file => [file, readFileSync(join(root, file))]);
}

test("deps traces joint support and cycles without changing files", () => {
  note("a", "[{type: supports, to: b}]");
  note("b");
  note("c", "[{type: supports, to: d}]\njointSupport: [[a, b]]");
  note("d", "[{type: supports, to: c}, {type: supports, to: e}]");
  note("e");
  const before = snapshot();
  const args = ["deps", root, "c"];
  const text = run(...args);
  expect(text.status).toBe(0);
  expect(text.stdout.trim()).toBe(`Dependencies of c
Upstream: 3
  a (depth 1, joint)
  b (depth 1, joint)
  d (depth 1)
Downstream: 2
  d (depth 1)
  e (depth 2)
Cycle: c, d`);
  expect(snapshot()).toEqual(before);
  const json = run(...args, "--json");
  expect(json.status).toBe(0);
  expect(JSON.parse(json.stdout)).toMatchObject({
    version: 1, command: "deps", id: "c",
    upstream: [{ id: "a", depth: 1, joint: true }, { id: "b", depth: 1, joint: true }, { id: "d", depth: 1, joint: false }],
    downstream: [{ id: "d", depth: 1, joint: false }, { id: "e", depth: 2, joint: false }],
    cycle: ["c", "d"],
  });
  expect(snapshot()).toEqual(before);
});

test("deps reports empty results and rejects unknown claims and invalid arguments", () => {
  note("a");
  const before = snapshot();
  expect(run("deps", root, "a").stdout).toContain("Upstream: 0\nDownstream: 0\nCycle: none");
  for (const flags of [[], ["--json"]]) {
    const error = run("deps", root, "unknown", ...flags);
    expect(error.status).toBe(2);
    expect(error.stdout).toBe("");
    expect(error.stderr).toContain("Unknown claim unknown");
  }
  for (const args of [[], ["a", "extra"], ["a", "--strict"], ["a", "--accept", "a"]])
    expect(run("deps", root, ...args).status).toBe(2);
  expect(snapshot()).toEqual(before);
});

test("impact uses temporary starts and leaves every file intact", () => {
  note("a", "[{type: supports, to: b}]");
  note("b");
  note("c", "[]", true);
  const before = snapshot();
  const args = ["impact", root, "a", "--accept", "a", "--accept", "c"];
  expect(run(...args).stdout).toContain("b (b.md)  Holds → Gap");
  const report = run(...args, "--json", "--strict");
  expect(report.status).toBe(1);
  expect(JSON.parse(report.stdout)).toMatchObject({
    removed: { id: "a", file: "a.md" }, startingPoints: ["c"],
    changes: [{ id: "b", from: "Holds", to: "Gap" }],
    claims: [{ id: "b", reason: "unsupported" }, { id: "c", reason: "accepted" }],
  });
  expect(run("check", root, "--accept", "a", "--json").stdout).toContain('"startingPoints":["a"]');
  expect(run("check", root, "--none").stdout).toContain("itholdsAccepted: true");
  expect(snapshot()).toEqual(before);
});

test("empty folders, gaps alone and clean checks", () => {
  expect(run("check", root, "--strict").status).toBe(0);
  note("a");
  expect(run("check", root).stdout).toContain("No starting points");
  expect(run("check", root, "--strict").status).toBe(1);
  expect(run("check", root, "--accept", "a", "--strict").status).toBe(0);
});

test("help, version, usage and input diagnostics", () => {
  expect(run("--help").stdout).toContain("itholds impact");
  expect(run("--help").stdout).toContain("itholds deps <folder> <id> [--json]");
  expect(run("--version").stdout.trim()).toBe(version);
  for (const args of [[], ["check"], ["impact", root, "unknown"], ["check", root, "--bad"],
    ["check", root, "--accept", "unknown"], ["check", root, "--none", "--accept", "a"]])
    expect(run(...args).status).toBe(2);
  expect(run("check", join(root, "missing")).stderr).toContain("missing");
  writeFileSync(join(root, "bad.md"), "---\nclaim: true\n---\n");
  const error = run("check", root, "--json");
  expect(error.status).toBe(2);
  expect(error.stdout).toBe("");
  expect(error.stderr).toContain("bad.md");
});

test("marked support counts immediately, missing targets fail strict even when all hold", () => {
  note("rain", "[{type: supports, to: wet, itholdsReview: true}]", true);
  note("wet");
  const ok = run("check", root, "--strict");
  expect(ok.status).toBe(0);
  expect(ok.stdout).toContain("already count");
  expect(ok.stdout).toContain("Holds: 2");
  const preview = run("impact", root, "wet", "--strict", "--json");
  expect(preview.status).toBe(1);
  expect(JSON.parse(preview.stdout)).toMatchObject({
    summary: { total: 1, holds: 1, gaps: 0 },
    missingReferences: [{ file: "rain.md", claimId: "rain", path: "links.0.to", missingId: "wet" }],
    reviewWarning: expect.stringContaining("already count"),
  });
  note("wet", "[{type: descriptive, label: near, to: lake}]");
  expect(run("check", root).stdout).toContain("Missing reference: wet (wet.md) links.0.to → lake");
  expect(run("check", root, "--strict").status).toBe(1);
  expect(run("impact", root, "rain", "--accept", "wet", "--strict").status).toBe(1);
  note("wet", "[{type: contradicts, to: wet}]");
  const bad = run("check", root, "--json");
  expect(bad.status).toBe(2);
  expect(bad.stderr).toContain("cannot contradict itself");
  expect(bad.stdout).toBe("");
});
