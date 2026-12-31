import { afterEach, beforeEach, expect, test } from "bun:test";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync,
  statSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const cli = join(import.meta.dir, "dist/itholds.cjs");
let root: string, folder: string, ui: string, origin: string, authorization: string;
let proc: ChildProcess | undefined;
const note = (id: string) => `---\nid: ${id}\ntitle: Test\nclaim: Synthetic\nlinks: []\ntags: [retain]\n---\nBody\n`;
const source = note("a").replaceAll("\n", "\r\n");
const write = (name: string, content: string) => writeFileSync(join(folder, name), content, { mode: 0o640 });
const read = (name: string) => readFileSync(join(folder, name), "utf8");
const env = () => ({ ...process.env, ITHOLDS_CANVAS_DIR: ui });

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "canvas-"));
  folder = join(root, "vault");
  ui = join(root, "ui");
  mkdirSync(folder);
  mkdirSync(ui);
  write("a.md", source);
  write("daily.md", "unrelated");
  write(".hidden.md", "hidden");
  mkdirSync(join(folder, "sub"));
  write("sub/b.md", note("b"));
  writeFileSync(join(ui, "index.html"), "<title>Example</title>");
  writeFileSync(join(ui, "app.js"), "void 0");
  writeFileSync(join(ui, "app.css"), "body {}");
  writeFileSync(join(ui, "private.md"), "unrelated");
  symlinkSync(join(folder, "a.md"), join(ui, "linked.js"));
});

async function start(...nodeArgs: string[]) {
  proc = spawn("node", [...nodeArgs, cli, "canvas", folder, "--no-open"], { env: env() });
  const [data] = await once(proc.stdout!, "data");
  const url = new URL(data.toString().trim());
  expect(url.hostname).toBe("127.0.0.1");
  expect(url.hash).toMatch(/^#session=[0-9a-f]{64}$/);
  origin = url.origin;
  authorization = "Bearer " + url.hash.slice(9);
}

async function stop() {
  if (!proc) return;
  const exit = once(proc, "exit");
  proc.kill("SIGTERM");
  proc = undefined;
  expect((await exit)[0]).toBe(0);
}

afterEach(async () => {
  await stop();
  rmSync(root, { recursive: true, force: true });
});

function api(body?: unknown, headers: Record<string, string> = {}) {
  return fetch(origin + "/api/map", {
    method: body === undefined ? "GET" : "PUT",
    headers: { authorization, origin, "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}
type Snapshot = { revision: string; folderId: string; files: { name: string; content: string }[] };
async function get() { return await (await api()).json() as Snapshot; }

test("launch rejects invalid options, missing assets, linked roots and invalid notes without logging content", () => {
  const run = (...args: string[]) => spawnSync("node", [cli, ...args], { env: env(), encoding: "utf8", timeout: 2000 });
  expect(run("canvas", folder, "--strict").status).toBe(2);
  expect(run("check", folder, "--no-open").status).toBe(2);
  symlinkSync(folder, join(root, "alias"));
  expect(run("canvas", join(root, "alias")).status).toBe(2);
  write("bad.md", "---\nclaim: [SENSITIVE\n---\n");
  const bad = run("canvas", folder);
  expect(bad.status).toBe(2);
  expect(bad.stderr).not.toContain("SENSITIVE");
  unlinkSync(join(folder, "bad.md"));
  ui = folder;
  expect(run("canvas", folder).status).toBe(2);
  ui = join(root, "missing");
  expect(run("canvas", folder).status).toBe(2);
});

// Lay out an installed package whose static files are hard links into a
// package store, as pnpm and Bun do, then launch it without an override.
function packaged() {
  const store = join(root, "store"), pkg = join(root, "pkg"), assets = join(pkg, "canvas");
  mkdirSync(store);
  mkdirSync(assets, { recursive: true });
  copyFileSync(cli, join(pkg, "itholds.cjs"));
  for (const [name, text] of [["index.html", "<title>Packaged</title>"], ["app.js", "void 1"], ["app.css", "a {}"]]) {
    writeFileSync(join(store, name), text);
    linkSync(join(store, name), join(assets, name));
  }
  const { ITHOLDS_CANVAS_DIR: _, ...clean } = process.env;
  const run = () => spawnSync("node", [join(pkg, "itholds.cjs"), "canvas", folder, "--no-open"],
    { env: clean, encoding: "utf8", timeout: 2000 });
  return { store, assets, run, clean, bin: join(pkg, "itholds.cjs") };
}

test("serves a packaged bundle hard-linked from a package store", async () => {
  const { assets, clean, bin } = packaged();
  expect(statSync(join(assets, "app.js")).nlink).toBe(2);
  proc = spawn("node", [bin, "canvas", folder, "--no-open"], { env: clean });
  const [data] = await once(proc.stdout!, "data");
  origin = new URL(data.toString().trim()).origin;
  expect(await (await fetch(origin)).text()).toContain("Packaged");
  expect(await (await fetch(origin + "/app.js")).text()).toBe("void 1");
  expect((await fetch(origin + "/a.md")).status).toBe(404);
});

test("refuses hard-linked overrides, links into the notes folder and symlinked packaged files", () => {
  const { store, assets, run } = packaged();
  linkSync(join(ui, "app.js"), join(root, "ui-link"));
  const override = spawnSync("node", [cli, "canvas", folder, "--no-open"], { env: env(), encoding: "utf8", timeout: 2000 });
  expect(override.status).toBe(2);
  expect(override.stderr).toContain("Missing or unsafe canvas bundle");
  linkSync(join(store, "app.js"), join(folder, "copy.js"));
  const linked = run();
  expect(linked.status).toBe(2);
  expect(linked.stderr).toContain("Missing or unsafe canvas bundle");
  unlinkSync(join(folder, "copy.js"));
  unlinkSync(join(assets, "app.css"));
  symlinkSync(join(store, "app.css"), join(assets, "app.css"));
  expect(run().stderr).toContain("Missing or unsafe canvas bundle");
  unlinkSync(join(assets, "app.css"));
  expect(run().stderr).toContain("Missing or unsafe canvas bundle");
});

test("only approved static files and authenticated same-origin API requests", async () => {
  await start();
  const page = await fetch(origin);
  expect(page.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  expect(await page.text()).toContain("Example");
  expect(await (await fetch(origin + "/app.js")).text()).toBe("void 0");
  for (const path of ["/a.md", "/private.md", "/linked.js", "/%2e%2e%2fa.md", "/api/map?x"])
    expect((await fetch(origin + path)).status).toBe(404);
  expect((await fetch(origin + "/api/map")).status).toBe(403);
  for (const headers of [{ authorization: "Bearer bad" }, { origin: "null" }, { host: "example.net" }] as Record<string, string>[])
    expect((await api(undefined, headers)).status).toBe(403);
  expect((await fetch(origin + "/api/map", { method: "PUT", headers: { authorization } })).status).toBe(403);
  expect((await api("bad")).status).toBe(400);
  expect((await api({}, { "content-type": "text/plain" })).status).toBe(415);
  expect((await api()).headers.get("cache-control")).toBe("no-store");
  await stop();
  await expect(fetch(origin)).rejects.toThrow();
});

test("batch changes only selected claims, keeps bytes and modes, rejects concurrent stale clients", async () => {
  await start();
  const initial = await get();
  expect(initial.files).toEqual([{ name: "a.md", content: source }]);
  const content = source.replace("Synthetic", "Edited");
  const mode = statSync(join(folder, "a.md")).mode;
  const files = [{ name: "a.md", content }, { name: "c.md", content: note("c") }];
  const results = await Promise.all([api({ ...initial, files }), api({ ...initial, files })]);
  expect(results.map(r => r.status).sort()).toEqual([200, 409]);
  const fresh = await get();
  expect(fresh.files).toEqual(files);
  expect(fresh.revision).not.toBe(initial.revision);
  expect(read("a.md")).toBe(content);
  expect(statSync(join(folder, "a.md")).mode).toBe(mode);
  expect(read("daily.md")).toBe("unrelated");
  expect(read("sub/b.md")).toBe(note("b"));
  expect(read(".hidden.md")).toBe("hidden");
  expect(readdirSync(folder)).not.toContain(".itholds-canvas");
  write("a.md", source);
  expect((await api(fresh)).status).toBe(409);
  expect(read("a.md")).toBe(source);
  await stop();
  const oldToken = authorization;
  await start();
  expect((await get()).folderId).toBe(initial.folderId);
  expect((await api(undefined, { authorization: oldToken })).status).toBe(403);
});

test("rejects unsafe names, ordinary files, duplicate IDs and invalid batches before publication", async () => {
  await start();
  const initial = await get();
  for (const name of ["../x.md", "sub/x.md", "sub\\x.md", ".hidden.md", "aux.md", "x.txt", "x.md:ads", "daily.md"]) {
    const result = await api({ ...initial, files: [{ name, content: note("x") }] });
    expect([400, 409]).toContain(result.status);
  }
  for (const files of [[], [...initial.files, ...initial.files], [{ name: "a.md", content: note("y") }],
      [{ name: "a.md", content: source.replace("[retain]", "[]") }],
      [{ name: "x.md", content: note("a") }],
      [{ name: "a.md", content: source + "edit" }, { name: "y.md", content: "invalid" }]])
    expect((await api({ ...initial, files })).status).toBe(400);
  expect(await get()).toEqual(initial);
  expect(read("daily.md")).toBe("unrelated");
});

test("refuses swapped directories, hard links and symlinks", async () => {
  await start();
  const initial = await get();
  const target = join(root, "target");
  writeFileSync(target, note("x"));
  const path = join(folder, "x.md");
  for (const link of [symlinkSync, linkSync]) {
    link(target, path);
    expect((await api()).status).toBe(409);
    expect((await api(initial)).ok).toBe(false);
    unlinkSync(path);
  }
  renameSync(folder, folder + "-old");
  mkdirSync(folder);
  expect((await api(initial)).status).toBe(409);
  expect(readdirSync(folder)).toEqual([]);
  expect(readFileSync(target, "utf8")).toBe(note("x"));
});

test("failed second publication keeps a recovery manifest and blocks further writes", async () => {
  const hook = join(root, "failure.cjs");
  writeFileSync(hook, 'require("node:fs").linkSync = () => { throw Error("injected"); }; require("node:module").syncBuiltinESMExports();');
  await start("--require", hook);
  const initial = await get();
  const files = [{ name: "a.md", content: source + "edit" }, { name: "c.md", content: note("c") }];
  expect((await api({ ...initial, files })).status).toBe(500);
  expect(read(".itholds-canvas/0.before")).toBe(source);
  expect(JSON.parse(read(".itholds-canvas/manifest.json"))).toEqual([
    { name: "a.md", created: false }, { name: "c.md", created: true },
  ]);
  expect((await api()).status).toBe(409);
  expect((await api(initial)).status).toBe(409);
});

const longest = ["x".repeat(252) + ".md", "界".repeat(84) + ".md"];

test("255 UTF-8 bytes including extension survive create, replace, stale save and restart", async () => {
  await start();
  const initial = await get();
  const files = longest.map((name, i) => ({ name, content: note("long" + i) }));
  for (const name of longest) {
    expect(Buffer.byteLength(name)).toBe(255);
    const oversized = [{ name: "a.md", content: source + "edit" }, { name: "x" + name, content: note("x") }];
    expect((await api({ ...initial, files: oversized })).status).toBe(400);
    expect(await get()).toEqual(initial);
  }
  expect((await api({ ...initial, files })).status).toBe(200);
  const created = await get();
  const edits = files.map(f => ({ ...f, content: f.content + "edited" }));
  expect((await api({ ...created, files: edits })).status).toBe(200);
  expect((await api({ ...created, files })).status).toBe(409);
  await stop();
  await start();
  expect((await get()).files).toEqual([...initial.files, ...edits]);
  expect(readdirSync(folder)).not.toContain(".itholds-canvas");
});

test("maximum-length targets use short staging names and recover after interrupted replacement", async () => {
  const hook = join(root, "interrupt.cjs");
  writeFileSync(hook, `
    const fs = require("node:fs");
    const rename = fs.renameSync;
    let count = 0;
    fs.renameSync = (...args) => {
      if (++count === 2) throw Error("interrupted");
      return rename(...args);
    };
    require("node:module").syncBuiltinESMExports();
  `);
  longest.forEach((name, i) => write(name, note("long" + i)));
  await start("--require", hook);
  const initial = await get();
  const files = longest.map((name, i) => ({ name, content: note("long" + i) + "edited" }));
  expect((await api({ ...initial, files })).status).toBe(500);
  expect(read(longest[0])).toBe(files[0].content);
  expect(read(longest[1])).toBe(note("long1"));
  expect(read(".itholds-canvas/1.after")).toBe(files[1].content);
  expect((await api()).status).toBe(409);
  await stop();
  const manifest = JSON.parse(read(".itholds-canvas/manifest.json"));
  expect(manifest).toEqual(longest.map(name => ({ name, created: false })));
  for (const [i, entry] of manifest.entries()) {
    const original = read(".itholds-canvas/" + i + ".before");
    expect(original).toBe(note("long" + i));
    write(entry.name, original);
  }
  renameSync(join(folder, ".itholds-canvas"), join(root, "recovered"));
  await start();
  expect((await get()).files).toEqual(initial.files);
});

function token(dir: string, operation: object) {
  const { preview } = require("../mcp/proposals") as typeof import("../mcp/proposals");
  const { notebookReader } = require("../mcp/notebook") as typeof import("../mcp/notebook");
  return preview(notebookReader(dir)(true), operation).result.token;
}

test("proposal review is single use, session bound, guarded against stale folders and keeps drafts out", async () => {
  await start();
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    fetch(origin + path, { method: "POST", headers: { authorization, origin, "content-type": "application/json", ...headers },
      body: JSON.stringify(body) });
  const premise = { name: "propose_premise", args: { id: "c", title: "C", claim: "C holds.", to: "a" } };
  const t = token(folder, premise);
  for (const headers of [{ authorization: "Bearer bad" }, { origin: "http://example.net" }, { "content-type": "text/plain" }] as Record<string, string>[])
    expect([403, 415]).toContain((await post("/api/proposals", { token: t }, headers)).status);
  expect((await fetch(origin + "/api/proposals", { method: "POST", headers: { authorization, "content-type": "application/json" },
    body: JSON.stringify({ token: t }) })).status).toBe(403);
  expect((await fetch(origin + "/api/proposals", { headers: { authorization } })).status).toBe(405);
  for (const bad of [{}, { token: 1 }, { token: "a b" }, { token: Buffer.from("{}").toString("base64url") }])
    expect([400, 422]).toContain((await post("/api/proposals", bad)).status);
  const outside = join(root, "outside");
  mkdirSync(outside);
  writeFileSync(join(outside, "a.md"), source);
  expect((await post("/api/proposals", { token: token(outside, premise) })).status).toBe(409);

  const open = async () => {
    const response = await post("/api/proposals", { token: t });
    expect(response.status).toBe(200);
    return await response.json() as Record<string, any>;
  };
  let review = await open();
  expect(review).toMatchObject({ file: "c.md", author: "agent", verdicts: [{ id: "c", before: null, after: "Gap" }] });
  expect(review.diff).toContain("+++ b/c.md");
  expect(review).not.toHaveProperty("token");
  const decide = (decision: string, r = review, revision = r.revision) =>
    post("/api/proposals/decision", { review: r.review, decision, revision });
  expect((await decide("reject")).status).toBe(200);
  expect((await decide("accept")).status).toBe(409);
  expect(readdirSync(folder)).not.toContain("c.md");

  review = await open();
  const replaced = await open();
  expect((await decide("accept")).status).toBe(409);
  expect((await decide("accept", replaced, "0".repeat(64))).status).toBe(409);
  review = await open();
  write("a.md", source + "outside edit");
  expect((await decide("accept")).status).toBe(409);
  expect(readdirSync(folder)).not.toContain("c.md");
  write("a.md", source);

  const fresh = token(folder, premise);
  review = await (await post("/api/proposals", { token: fresh })).json();
  mkdirSync(join(folder, ".itholds-canvas"));
  expect((await decide("accept")).status).toBe(409);
  rmSync(join(folder, ".itholds-canvas"), { recursive: true });
  review = await (await post("/api/proposals", { token: fresh })).json();
  const before = (await get()).revision;
  expect(review.revision).toBe(before);
  const accepted = await decide("accept");
  expect(await accepted.json()).toEqual({ decision: "accepted", file: "c.md" });
  expect(read("c.md")).toContain("itholdsReview: true");
  expect(read("a.md")).toBe(source);
  expect((await get()).revision).not.toBe(before);
  expect((await post("/api/proposals", { token: fresh })).status).toBe(422);
  expect(readdirSync(folder)).not.toContain(".itholds-write.tmp");
});
