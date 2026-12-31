import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { toClaims, GraphSchema, formatNote, load, parseNote, save, type Claim, type Link } from "../src";

let root: string;
const file = (name: string) => join(root, name);
const body = "¿Qué? Πέτρος e\u0301\r\n---\n\nend  ";
const support: Link = { type: "supports", to: "B" };
function claim(id: string, links: Link[] = []): Claim {
  return { id, title: "Título " + id, claim: "One\n---\ntwo", links };
}
function put(id: string, links: Link[] = []) {
  writeFileSync(file(id + ".md"), formatNote(claim(id, links), body));
}
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "itholds-test-"));
  put("A", [support]);
  put("B");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

test("graph validation works without pages", () => {
  expect(toClaims(GraphSchema.parse([claim("B")]))[0]).toEqual(claim("B"));
  expect(GraphSchema.parse([claim("A", [support])])[0].links[0].to).toEqual({ status: "missing", missingId: "B" });
  expect(() => GraphSchema.parse([claim("A"), claim("A")])).toThrow(/duplicate ID A/);
  expect(() => GraphSchema.parse([{ ...claim("B"), links: [{ type: "descriptive", to: "B" }] }])).toThrow(/label/);
});

test("canonical export preserves body bytes and is stable across exports", () => {
  const book = load(root);
  expect(book.pages.get("A")?.body).toBe(body);
  save(file("one"), book);
  const again = load(file("one"));
  expect(again).toEqual(book);
  save(file("two"), again);
  for (const name of ["A.md", "B.md"]) {
    expect(readFileSync(file("one/" + name))).toEqual(readFileSync(file("two/" + name)));
  }
});

test("CRLF fences and empty or unterminated bodies", () => {
  const header = formatNote(claim("A"), "").replaceAll("\n", "\r\n");
  for (const suffix of ["", "α", "\n\n", body]) {
    expect(parseNote(header + suffix).body).toBe(suffix);
  }
});

test("misspelled field names its source", () => {
  writeFileSync(file("B.md"), formatNote(claim("B"), body).replace("title:", "titel:"));
  expect(() => load(root)).toThrow(/B\.md[\s\S]*titel/);
});

test("moving and renaming leaves references intact", () => {
  mkdirSync(file("sub"));
  renameSync(file("B.md"), file("sub/new.md"));
  const book = load(root);
  expect(book.pages.get("B")?.file).toBe("sub/new.md");
  expect(toClaims(book.graph).find(c => c.id === "A")?.links).toEqual([support]);
  save(file("copy"), book);
  expect(load(file("copy"))).toEqual(book);
});

test("deleting a target reports the referring file and missing ID", () => {
  rmSync(file("B.md"));
  const book = load(root);
  expect(book.gaps).toEqual([{ file: "A.md", claimId: "A", missingId: "B", path: "links.0.to" }]);
  expect(book.graph[0].links[0].to).toEqual({ status: "missing", missingId: "B" });
  save(file("out"), book);
  expect(load(file("out"))).toEqual(book);
  writeFileSync(file("out/B.md"), formatNote(claim("B"), ""));
  const repaired = load(file("out"));
  expect(repaired.gaps).toEqual([]);
  expect(repaired.graph[0].links[0].to).toEqual({ status: "resolved", id: "B" });
});

test("duplicate ID names both files", () => {
  writeFileSync(file("copy.md"), formatNote(claim("B"), ""));
  expect(() => load(root)).toThrow("copy.md: id: duplicate ID B (first in B.md)");
});

test("rejects malformed UTF-8 and unsupported metadata", () => {
  writeFileSync(file("B.md"), Buffer.from([0xff]));
  expect(() => load(root)).toThrow(/B.md/);
  const note = formatNote(claim("B"), "");
  for (const line of ["id: B", "# keep me", "other: !unknown x"]) {
    expect(() => parseNote(note.replace("id:", line + "\nid:"), "B.md")).toThrow(/B.md/);
  }
});

test("save refuses overwrites, unsafe paths, orphan pages and collisions", () => {
  const book = load(root);
  expect(() => save(root, book)).toThrow(/EEXIST/);
  const page = book.pages.get("A")!;
  page.file = "../unsafe.md";
  expect(() => save(file("out"), book)).toThrow(/unsafe/);
  page.file = "B.md";
  expect(() => save(file("out"), book)).toThrow(/duplicate note path/);
  page.file = "A.md";
  book.pages.set("C", page);
  expect(() => save(file("out"), book)).toThrow(/extra pages/);
});

function git(...args: string[]) {
  const result = Bun.spawnSync(["git", "-c", "user.name=Trial", "-c", "user.email=trial@example.invalid",
    "-c", "commit.gpgSign=false", "-c", "core.hooksPath=/dev/null", ...args],
    { cwd: root, env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } });
  if (result.exitCode) throw Error(result.stdout.toString() + result.stderr.toString());
  return result.stdout.toString();
}

function branches(second: string) {
  put("A");
  put("C");
  git("init", "-q", "-b", "base");
  git("add", ".");
  git("commit", "-qm", "base");
  git("switch", "-qc", "left");
  put("A", [support]);
  git("commit", "-qam", "A supports B");
  git("switch", "-qc", "right", "base");
  put(second, [{ type: "contradicts", to: "C" }]);
  git("commit", "-qam", second + " contradicts C");
}

test("Git merges additions to different notes", () => {
  branches("B");
  git("merge", "--no-edit", "left");
  expect(toClaims(load(root).graph).map(c => c.links)).toEqual([[support], [{ type: "contradicts", to: "C" }], []]);
});

test("Git flags competing edits to the same empty list", () => {
  branches("A");
  expect(() => git("merge", "--no-edit", "left")).toThrow(/CONFLICT/);
  expect(git("status", "--porcelain").trim()).toBe("UU A.md");
  expect(() => load(root)).toThrow(/A.md/);
  put("A", [support, { type: "contradicts", to: "C" }]);
  git("add", "A.md");
  git("commit", "-qm", "keep both links");
  expect(load(root).graph[0].links).toHaveLength(2);
});

test("descriptive arrows retain labels and direction alongside logical links", () => {
  const links: Link[] = [{ type: "descriptive", to: "B", label: "café: α #1" }, support];
  put("A", links);
  save(file("out"), load(root));
  expect(toClaims(load(file("out")).graph)[0].links).toEqual(links);
});

test("joint support stays grouped alongside an independent edge", () => {
  const conclusion = { ...claim("C"), jointSupport: [["A", "B"], ["A", "D"]] };
  writeFileSync(file("C.md"), formatNote(conclusion, body));
  put("B", [{ type: "supports", to: "C" }]);
  const book = load(root);
  expect(book.graph[2].links).toEqual([]);
  expect(book.graph[2].jointSupport).toEqual([
    [{ status: "resolved", id: "A" }, { status: "resolved", id: "B" }],
    [{ status: "resolved", id: "A" }, { status: "missing", missingId: "D" }],
  ]);
  expect(book.gaps).toEqual([{ file: "C.md", claimId: "C", missingId: "D", path: "jointSupport.1.1" }]);
  save(file("out"), book);
  expect(load(file("out"))).toEqual(book);
  expect(toClaims(book.graph)[2]).toEqual(conclusion);
});

test("a joint premise group needs at least two distinct IDs", () => {
  for (const group of [[], ["A"], ["A", "A"], ["A", "B", "A"]]) {
    expect(() => GraphSchema.parse([{ ...claim("C"), jointSupport: [group] }])).toThrow(/jointSupport/);
  }
});

test("preserve nested metadata separately from the graph", () => {
  const metadata = 'tags: [uno, δύο]\naliases: ["001", "sí"]\napp: {title: x, flags: [true, null, 3]}\n';
  writeFileSync(file("A.md"), formatNote(claim("A", [support]), body).replace("id:", metadata + "id:"));
  const book = load(root);
  expect(book.pages.get("A")?.extra).toEqual({
    tags: ["uno", "δύο"], aliases: ["001", "sí"], app: { title: "x", flags: [true, null, 3] },
  });
  expect(toClaims(book.graph)[0]).toEqual(claim("A", [support]));
  save(file("out"), book);
  expect(load(file("out"))).toEqual(book);
});

test("near misses are errors even alongside valid fields", () => {
  for (const key of ["linkz", "titel", "cliam", "jointSuport", "Titles", "ID"]) {
    writeFileSync(file("A.md"), formatNote(claim("A"), "").replace("id:", key + ": x\nid:"));
    expect(() => load(root)).toThrow(new RegExp("A.md.*" + key));
  }
});

test("hidden notes and directories are ignored recursively", () => {
  mkdirSync(file("folder/.obsidian"), { recursive: true });
  for (const path of [".draft.md", "folder/.draft.md", "folder/.obsidian/note.md"])
    writeFileSync(file(path), "invalid");
  expect(load(root).graph).toHaveLength(2);
});

test("export refuses metadata collisions and unsafe numeric values", () => {
  expect(() => formatNote(claim("A"), "", "A.md", { id: "B" })).toThrow(/A.md.*id/);
  expect(() => formatNote(claim("A"), "", "A.md", { serial: 2 ** 54 })).toThrow(/unsafe integer/);
});

test("report every unresolved occurrence without dropping other claims", () => {
  put("A", [{ type: "descriptive", label: "see", to: "gone" }, { type: "supports", to: "gone" }]);
  const book = load(root);
  expect(book.graph).toHaveLength(2);
  expect(book.gaps.map(g => g.path)).toEqual(["links.0.to", "links.1.to"]);
});

test("ordinary notes don't shift gap or duplicate diagnostics", () => {
  writeFileSync(file("empty.md"), "---\n---\n");
  writeFileSync(file("0.md"), "# Notes\nclaim: in body only");
  writeFileSync(file("1.md"), "---\nid: x\ntitle: Draft\ntags: [work]\n---\n");
  put("B", [{ type: "supports", to: "gone" }]);
  const book = load(root);
  expect(book.skipped).toBe(3);
  expect(book.gaps[0].file).toBe("B.md");
  expect(() => parseNote("ordinary")).toThrow();
  writeFileSync(file("copy.md"), formatNote(claim("B"), ""));
  expect(() => load(root)).toThrow("copy.md: id: duplicate ID B (first in B.md)");
});

test("empty frontmatter never consumes a claim-shaped body", () => {
  for (const newline of ["\n", "\r\n"]) {
    const source = ["---", "---", "id: fake", "title: example", "claim: example", "links: []", "---", ""].join(newline);
    writeFileSync(file("ordinary.md"), source);
    const book = load(root);
    expect(book.skipped).toBe(1);
    expect(book.graph.map(c => c.id)).toEqual(["A", "B"]);
    expect(() => parseNote(source)).toThrow("expected a frontmatter mapping");
  }
});

test("partial claim metadata and broken frontmatter name the note", () => {
  for (const key of ["claim", "links", "jointSupport", "itholdsAccepted", '"claim"']) {
    writeFileSync(file("bad.md"), `---\n${key}: true\n---\n`);
    expect(() => load(root)).toThrow("bad.md");
  }
  for (const source of ["---\nclaim: x", "---\nclaim: [\n---\n"]) {
    writeFileSync(file("bad.md"), source);
    expect(() => load(root)).toThrow("bad.md");
  }
});

test("claim and link review marks survive resolution and Markdown export independently", () => {
  const note = { ...claim("A", [support, { ...support, itholdsReview: true }]), itholdsReview: false };
  writeFileSync(file("A.md"), formatNote(note, body));
  const book = load(root);
  expect(toClaims(book.graph)[0]).toEqual(note);
  save(file("copy"), book);
  expect(toClaims(load(file("copy")).graph)[0]).toEqual(note);
  expect(GraphSchema.safeParse([{ ...note, itholdsReview: "true" }]).success).toBe(false);
  expect(GraphSchema.safeParse([claim("A"), { ...claim("B"), links: [{ ...support, itholdsReview: 1 }] }]).success).toBe(false);
});
