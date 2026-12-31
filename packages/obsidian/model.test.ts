import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NoteIndex } from "./model";
import { explain } from "./wording";

function note(id: string, links = "[]", extra = "") {
  return `---\nid: ${id}\ntitle: ${id}\nclaim: Statement ${id}\nlinks: ${links}\n${extra}\n---\n`;
}

const accepted = "itholdsAccepted: true";
const files: Record<string, string> = {
  "Rain.md": note("rain", "[{type: supports, to: wet}, {type: contradicts, to: dry}, {type: descriptive, label: near, to: lake}]", accepted),
  "Dry.md": note("dry"),
  "Path.md": note("wet"),
  "Creek.md": note("flood", "[]", "jointSupport: [[rain, tide]]"),
  "Open.md": note("open", "[{type: contradicts, to: closed}, {type: supports, to: walk}]", accepted),
  "Closed.md": note("closed", "[]", accepted),
  "Walk.md": note("walk", "[{type: partly_supports, to: hike}]"),
  "Hike.md": note("hike"),
  "Log.md": "---\ntitle: Diary\n---\nToday",
  "Plain.md": "Ordinary note",
};

async function scan(input = files, index = new NoteIndex()) {
  return (await index.scan(Object.keys(input), async path => input[path]))!;
}

test("current claim explains starting points, full support and both kinds of opposition", async () => {
  const { current } = await scan();
  expect(current("Rain.md")!.finding).toEqual({ state: "Holds", reason: "accepted" });
  expect(current("Rain.md")!.missing).toEqual(["lake"]);
  expect(current("Path.md")!.finding).toEqual({ state: "Holds", reason: "supported", premises: ["rain"] });
  expect(current("Dry.md")!.finding).toEqual({ state: "Doesn't hold", reason: "contradicted", by: ["rain"] });
  expect(current("Closed.md")!.finding).toEqual({ state: "Conflict", reason: "conflict", by: ["open"] });
  expect(explain(current("Open.md")!.finding).groups[0].ids).toEqual(["closed"]);
});

test("gaps distinguish missing, partial, unsupported and indirect conflict", async () => {
  const { claims } = await scan({ ...files, "Hill.md": note("hill") });
  expect(claims.flood).toEqual({ state: "Gap", reason: "missing", blocked: [["tide"]], partial: [] });
  expect(explain(claims.flood).groups[0].ids).toEqual(["tide"]);
  expect(claims.walk.reason).toBe("relies_on_conflict");
  expect(claims.hike.reason).toBe("partial");
  expect(explain(claims.hike).groups[0].ids).toEqual(["walk"]);
  expect(claims.hill.reason).toBe("unsupported");
});

test("summary excludes ordinary notes, hidden files and claims that hold", async () => {
  const report = await scan({ ...files, ".hidden/Bad.md": "---\n" });
  expect(report.summary).toEqual(["closed", "dry", "flood", "hike", "open", "walk"]);
  expect(report.current("Log.md")).toBeUndefined();
  expect(report.current("Plain.md")).toBeUndefined();
  expect(report.pages.get("dry")?.path).toBe("Dry.md");
});

test("preview leaves current findings intact", async () => {
  const report = await scan();
  expect(report.current("Rain.md")!.preview()).toEqual([
    { id: "dry", from: "Doesn't hold", to: "Gap" },
    { id: "wet", from: "Holds", to: "Gap" },
  ]);
  expect(report.claims.wet.state).toBe("Holds");
});

test("create, modify, rename and delete refresh the affected paths", async () => {
  const index = new NoteIndex();
  const input = { "Path.md": files["Path.md"] } as Record<string, string>;
  const refresh = () => scan(input, index);
  expect((await refresh()).claims.wet.state).toBe("Gap");
  input["Rain.md"] = files["Rain.md"];
  expect((await refresh()).claims.wet.state).toBe("Holds");
  input["Rain.md"] = note("rain");
  index.invalidate("Rain.md");
  expect((await refresh()).claims.wet.state).toBe("Gap");
  delete input["Rain.md"];
  input["Folder/Rain.md"] = files["Rain.md"];
  index.invalidate();
  expect((await refresh()).pages.get("rain")?.path).toBe("Folder/Rain.md");
  delete input["Folder/Rain.md"];
  index.invalidate("Folder/Rain.md");
  expect((await refresh()).claims.wet.state).toBe("Gap");
});

test("an invalidated read cannot overwrite a newer result", async () => {
  const index = new NoteIndex();
  const pending = index.scan(["Path.md"], async () => note("old"));
  index.invalidate("Path.md");
  expect(await pending).toBeUndefined();
  expect((await scan(files, index)).current("Path.md")!.id).toBe("wet");
});

test("errors identify malformed files and both duplicate paths", async () => {
  for (const bad of ["---\n", "---\nclaim: [\n---", "---\nclaim: x\n---"]) {
    await expect(scan({ "Bad.md": bad })).rejects.toThrow("Bad.md:");
  }
  await expect(scan({ "B.md": note("a"), "A.md": note("a") })).rejects.toThrow("B.md: id: duplicate ID a (first in A.md)");
  await expect(new NoteIndex().scan(["Lost.md"], async () => { throw Error("unreadable"); }))
    .rejects.toThrow("Lost.md: unreadable");
});

function cliReport(input: Record<string, string>, remove?: string) {
  const folder = mkdtempSync(join(tmpdir(), "itholds-test-"));
  try {
    for (const [file, source] of Object.entries(input)) writeFileSync(join(folder, file), source);
    const args = remove ? ["impact", folder, remove] : ["check", folder];
    const result = Bun.spawnSync(["bun", "../cli/cli.ts", ...args, "--json"], { cwd: import.meta.dir });
    expect(result.exitCode).toBe(0);
    return JSON.parse(result.stdout.toString());
  } finally {
    rmSync(folder, { recursive: true });
  }
}

test("matches CLI JSON v1 for the same folder and removal", async () => {
  const report = await scan();
  const check = cliReport(files);
  expect(check.version).toBe(1);
  expect(check.claims).toEqual(Object.entries(report.claims).map(([id, finding]) =>
    ({ id, file: report.pages.get(id)!.path, ...finding })));
  expect(cliReport(files, "rain").changes).toEqual(report.current("Rain.md")!.preview());
});

test("draft 5 claim and link review marks preserve the same findings as the CLI", async () => {
  const marked = {
    "Rain.md": note("rain", "[{type: supports, to: wet, itholdsReview: true}]", accepted),
    "Path.md": note("wet", "[]", "itholdsReview: true"),
  };
  const report = await scan(marked);
  const check = cliReport(marked);
  expect(check.unreviewed).toHaveLength(2);
  expect(report.current("Rain.md")!.finding).toEqual({ state: "Holds", reason: "accepted" });
  expect(report.current("Path.md")!.finding).toEqual({ state: "Holds", reason: "supported", premises: ["rain"] });
  expect(check.claims).toEqual(Object.entries(report.claims).map(([id, finding]) =>
    ({ id, file: report.pages.get(id)!.path, ...finding })));
});

test("review list matches CLI for holding claims, marked links and manual edits", async () => {
  const index = new NoteIndex();
  const input = {
    "Gauge.md": note("gauge", `[
      {type: supports, to: wet, itholdsReview: true},
      {type: descriptive, label: recorded at, to: station, itholdsReview: true},
      {type: contradicts, to: dry, itholdsReview: false},
      {type: partly_supports, to: flood}
    ]`, accepted + "\nitholdsReview: true"),
    "Path.md": note("wet", "[]", "itholdsReview: false"),
    "Dry.md": note("dry"),
  };
  const refresh = async () => {
    index.invalidate("Gauge.md");
    const result = await scan(input, index);
    expect(result.unreviewed).toEqual(cliReport(input).unreviewed ?? []);
    return result;
  };
  const first = await refresh();
  expect(first.summary).not.toContain("gauge");
  expect(first.claims.gauge.state).toBe("Holds");
  expect(first.unreviewed).toHaveLength(3);
  expect(first.current("Gauge.md")!.review).toEqual(first.unreviewed);
  expect(first.current("Path.md")!.review).toEqual([]);
  input["Gauge.md"] = input["Gauge.md"].replace("\nitholdsReview: true", "");
  expect((await refresh()).unreviewed.map(item => item.linkIndex)).toEqual([0, 1]);
  input["Gauge.md"] = input["Gauge.md"].replaceAll("itholdsReview: true", "itholdsReview: false");
  expect((await refresh()).unreviewed).toEqual([]);
});

test("vault and preview warn about the same references as the CLI", async () => {
  const result = await scan();
  expect(result.references).toEqual(cliReport(files).missingReferences);
  expect(result.references.map(r => r.missingId)).toEqual(["tide", "lake"]);
  expect(result.current("Path.md")!.previewReferences()).toEqual(cliReport(files, "wet").missingReferences);
  await expect(scan({ "Bad.md": note("sun", "[{type: contradicts, to: sun}]") }))
    .rejects.toThrow("cannot contradict itself");
});
