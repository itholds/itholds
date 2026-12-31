import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const [, , prefix, plugin] = process.argv;
const cwd = prefix;
const vault = resolve("sample-vault");
const cli = prefix + "/bin/itholds";
const server = prefix + "/bin/itholds-mcp";
const version = product => JSON.parse(readFileSync(`packages/${product}/package.json`)).version;
assert.equal(execFileSync(cli, ["--version"], { cwd }).toString().trim(), version("cli"));
// Exercise the installed package without a development bundle override.
const canvas = spawn(cli, ["canvas", vault, "--no-open"], {
  cwd, env: { ...process.env, ITHOLDS_CANVAS_DIR: "" }, stdio: ["ignore", "pipe", "inherit"],
});
const stopped = once(canvas, "exit");
const timeout = setTimeout(() => canvas.kill("SIGKILL"), 15000);
try {
  const lines = createInterface({ input: canvas.stdout });
  const { value } = await lines[Symbol.asyncIterator]().next();
  assert.ok(value, "Canvas server failed to start");
  const { origin, hash } = new URL(value);
  for (const name of ["index.html", "app.js", "app.css"]) {
    const response = await fetch(origin + (name === "index.html" ? "/" : "/" + name));
    assert.equal(response.status, 200);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), readFileSync("apps/canvas/dist/" + name));
  }
  const response = await fetch(origin + "/api/map", {
    headers: { Authorization: "Bearer " + hash.slice("#session=".length) },
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).files.length, 4);
} finally {
  canvas.kill();
  const [code] = await stopped;
  clearTimeout(timeout);
  assert.equal(code, 0);
}

// Unknown and conflicting modes fail closed before reading notes.
for (const args of [["--write", vault], ["--read-only", "--propose", vault], ["--propose", "--review", vault], [vault, vault], []]) {
  const denied = spawnSync(server, args, { cwd, timeout: 5000, env: { ...process.env, ITHOLDS_SOURCE_WRITES: "enabled" } });
  assert.equal(denied.status, 2, args.join(" "));
  assert.match(denied.stderr.toString(), /Usage/);
}
const tree = dir => Object.fromEntries(readdirSync(dir).sort().map(name => [name, readFileSync(join(dir, name), "utf8")]));
const pristine = tree(vault);

const client = new Client({ name: "archive-test", version: "1" });
try {
  await client.connect(new StdioClientTransport({ command: server, args: ["--read-only", vault], cwd }));
  assert.equal(client.getServerVersion().version, version("mcp"));
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(t => t.name).sort(), ["check", "deps", "impact", "list_claims", "read_claim"]);
  assert.ok(tools.every(t => t.annotations.readOnlyHint && !t.annotations.openWorldHint));
  const call = async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args });
    assert.ok(!result.isError);
    return result.structuredContent;
  };
  assert.equal((await call("list_claims")).claims.length, 4);
  assert.equal((await call("read_claim", { id: "notice" })).id, "notice");
  for (const name of ["check", "deps", "impact"]) {
    const ids = name === "check" ? [] : ["draft"];
    const report = JSON.parse(execFileSync(cli, [name, vault, ...ids, "--json"], { cwd }));
    assert.deepEqual(await call(name, { id: ids[0] }), report);
  }
} finally {
  await client.close();
}

// Opt-in proposals on a disposable copy, reviewed only through a pseudo-terminal.
const copy = mkdtempSync(join(tmpdir(), "itholds-smoke-"));
cpSync(vault, copy, { recursive: true });
const snapshot = () => Object.fromEntries(readdirSync(copy).sort().map(name => [name, readFileSync(join(copy, name), "utf8")]));
const review = (token, decision) => spawnSync("python3", [resolve("packages/mcp/review-test.py"), token, decision,
  server, "--review", copy], { cwd, encoding: "utf8", timeout: 15000 });
const proposer = new Client({ name: "archive-test", version: "1" });
try {
  await proposer.connect(new StdioClientTransport({ command: server, args: ["--propose", copy], cwd }));
  const { tools } = await proposer.listTools();
  assert.deepEqual(tools.map(t => t.name).sort(), ["check", "deps", "find_gaps", "impact", "list_claims", "propose_claim",
    "propose_connect", "propose_disconnect", "propose_edit", "propose_premise", "read_claim"]);
  assert.ok(tools.every(t => t.annotations.readOnlyHint && !t.annotations.openWorldHint));
  const call = async (name, args = {}) => {
    const result = await proposer.callTool({ name, arguments: args });
    assert.ok(!result.isError, name);
    return result.structuredContent;
  };
  const cliCheck = () => JSON.parse(execFileSync(cli, ["check", copy, "--json"], { cwd }));
  assert.equal((await proposer.callTool({ name: "apply", arguments: {} })).isError, true);
  assert.deepEqual((await call("find_gaps")).gaps.map(g => g.id), ["sign"]);
  const original = snapshot();
  const premise = await call("propose_premise", { id: "radio", title: "Radio call", claim: "The captain confirmed West Pier.", to: "sign" });
  assert.deepEqual(snapshot(), original);
  assert.deepEqual(premise.before, cliCheck());
  assert.equal(spawnSync(server, ["--review", copy], { cwd, input: premise.token + "\n", timeout: 5000 }).status, 2);
  const rejected = review(premise.token, "no");
  assert.equal(rejected.status, 0, rejected.stdout);
  assert.match(rejected.stdout, /Rejected/);
  assert.deepEqual(snapshot(), original);
  const approved = review(premise.token, "yes");
  assert.equal(approved.status, 0, approved.stdout);
  assert.match(approved.stdout, /Applied/);
  assert.deepEqual(Object.keys(snapshot()), [...Object.keys(original), "radio.md"].sort());
  assert.deepEqual(premise.after, cliCheck());
  assert.deepEqual(await call("check"), cliCheck());
  assert.deepEqual(await call("impact", { id: "radio" }), JSON.parse(execFileSync(cli, ["impact", copy, "radio", "--json"], { cwd })));
  assert.notEqual(review(premise.token, "yes").status, 0);
  const stale = await call("propose_edit", { id: "radio", body: "Ask for the call log." });
  writeFileSync(join(copy, "radio.md"), readFileSync(join(copy, "radio.md"), "utf8") + "Edited elsewhere.\n");
  const before = snapshot();
  const refused = review(stale.token, "yes");
  assert.notEqual(refused.status, 0);
  assert.match(refused.stdout, /Stale/);
  assert.deepEqual(snapshot(), before);
} finally {
  await proposer.close();
  rmSync(copy, { recursive: true, force: true });
}

// The default applies supported edits directly to a disposable copy.
const direct = mkdtempSync(join(tmpdir(), "itholds-smoke-"));
cpSync(vault, direct, { recursive: true });
const race = join(mkdtempSync(join(tmpdir(), "itholds-race-")), "race.cjs");
const editor = new Client({ name: "archive-test", version: "1" });
try {
  await editor.connect(new StdioClientTransport({ command: server, args: [direct], cwd }));
  const { tools } = await editor.listTools();
  const hints = Object.fromEntries(tools.map(t => [t.name, t.annotations]));
  assert.deepEqual(Object.keys(hints).sort(), ["add_claim", "add_premise", "check", "connect_claims", "deps", "edit_claim",
    "find_gaps", "impact", "list_claims", "read_claim"]);
  for (const name of ["add_claim", "add_premise", "connect_claims", "edit_claim"])
    assert.equal(hints[name].readOnlyHint, false, name);
  assert.equal(hints.edit_claim.destructiveHint, true);
  assert.ok(tools.every(t => !t.annotations.openWorldHint));
  const call = async (name, args) => {
    const result = await editor.callTool({ name, arguments: args });
    assert.ok(!result.isError, name + JSON.stringify(result.content));
    return result.structuredContent;
  };
  const cliCheck = () => JSON.parse(execFileSync(cli, ["check", direct, "--json"], { cwd }));
  const before = tree(direct);
  for (const [name, args] of [["add_claim", { id: "x", title: "X", claim: "X.", itholdsAccepted: true }],
    ["disconnect_claims", { from: "notice", link: { type: "supports", to: "sign" } }], ["propose_claim", { id: "x", title: "X", claim: "X." }]])
    assert.equal((await editor.callTool({ name, arguments: args })).isError, true, name);
  assert.deepEqual(tree(direct), before);
  const premise = await call("add_premise", { id: "radio", title: "Radio call", claim: "The captain confirmed West Pier.", to: "sign" });
  assert.equal(premise.applied, true);
  assert.equal(premise.file, "radio.md");
  assert.deepEqual(premise.verdicts, [{ id: "radio", before: null, after: "Gap" }]);
  assert.deepEqual(premise.after, cliCheck());
  const edit = await call("edit_claim", { id: "draft", claim: "The draft timetable lists East Pier." });
  assert.equal(edit.file, "draft.md");
  assert.match(readFileSync(join(direct, "draft.md"), "utf8"), /itholdsAccepted: false/);
  assert.ok(!edit.after.startingPoints.includes("draft"));
  assert.ok(edit.verdicts.length > 0);
  assert.deepEqual(edit.after, cliCheck());
  assert.deepEqual(await call("impact", { id: "radio" }), JSON.parse(execFileSync(cli, ["impact", direct, "radio", "--json"], { cwd })));
} finally {
  await editor.close();
}
// A concurrent editor during the write makes the default refuse and leave that edit intact.
writeFileSync(race, `const fs = require("node:fs"), sync = fs.fsyncSync;
fs.fsyncSync = fd => { sync(fd); fs.fsyncSync = sync; fs.appendFileSync(${JSON.stringify(join(direct, "fare.md"))}, "Edited elsewhere.\\n"); };`);
const racer = new Client({ name: "archive-test", version: "1" });
try {
  await racer.connect(new StdioClientTransport({ command: process.execPath, args: ["--require", race, server, direct], cwd }));
  const fare = readFileSync(join(direct, "fare.md"), "utf8");
  const result = await racer.callTool({ name: "connect_claims", arguments: { from: "fare", link: { type: "contradicts", to: "radio" } } });
  assert.equal(result.isError, true);
  assert.match(JSON.stringify(result.content), /changed/);
  assert.equal(readFileSync(join(direct, "fare.md"), "utf8"), fare + "Edited elsewhere.\n");
  assert.ok(!readdirSync(direct).includes(".itholds-write.tmp"));
} finally {
  await racer.close();
  rmSync(direct, { recursive: true, force: true });
  rmSync(dirname(race), { recursive: true, force: true });
}
assert.deepEqual(tree(vault), pristine);

// Load the distributed CommonJS file with a simulated desktop host. Node modules load only on demand.
const notices = [], opened = [], unload = [], saved = [];
class TFolder {
  constructor(path, parent) { Object.assign(this, { path, parent }); }
  isRoot() { return this.path === "/"; }
}
class FileSystemAdapter { constructor(base) { this.base = base; } getBasePath() { return this.base; } }
class MarkdownView { constructor(file) { this.file = file; } async save() { saved.push(this.file.path); } }
const host = {
  Plugin: class {}, ItemView: class {}, Modal: class {}, FuzzySuggestModal: class {}, PluginSettingTab: class {},
  Setting: class {}, TFile: class {}, TFolder, FileSystemAdapter, MarkdownView, Platform: { isDesktopApp: true },
  Notice: class { constructor(message) { notices.push(message); } },
};
const nodeModules = { child_process: await import("node:child_process"), fs: await import("node:fs") };
const loaded = [];
const mod = { exports: {} };
runInNewContext(readFileSync(plugin + "/main.js", "utf8"), {
  module: mod, exports: mod.exports, setTimeout, clearTimeout,
  window: { open: url => { opened.push(url); } },
  require(name) {
    loaded.push(name);
    if (name === "obsidian") return host;
    assert.ok(name in nodeModules, name);
    return nodeModules[name];
  },
});
assert.deepEqual(loaded, ["obsidian"]);
// Synthetic notes in folders whose names need quoting in a shell.
const desk = mkdtempSync(join(tmpdir(), "itholds plugin "));
const notes = join(desk, "My vault", "Ferry notes $(touch x); 'a'");
cpSync(vault, notes, { recursive: true });
const before = tree(notes);
const folder = new TFolder("Ferry notes $(touch x); 'a'");
const instance = new mod.exports.default();
const commands = {}, menus = [];
let view, revealed, data = {};
const leaf = { async setViewState(state) { assert.equal(state.type, view); } };
const openEditor = { view: new MarkdownView({ path: folder.path + "/sign.md", parent: folder }) };
const other = { view: new MarkdownView({ path: "elsewhere.md", parent: new TFolder("/") }) };
instance.app = {
  vault: { adapter: new FileSystemAdapter(join(desk, "My vault")) },
  workspace: {
    getLeavesOfType: type => type === "markdown" ? [openEditor, other] : [],
    getRightLeaf: () => leaf, revealLeaf: target => { revealed = target; },
    on: (name, callback) => { assert.equal(name, "file-menu"); menus.push(callback); },
  },
};
instance.registerView = (name, factory) => {
  view = name;
  assert.equal(factory(leaf).getViewType(), name);
};
instance.addCommand = value => { commands[value.id] = value; };
instance.registerEvent = instance.addSettingTab = instance.registerDomEvent = () => {};
instance.register = callback => { unload.push(callback); };
instance.loadData = async () => data;
await instance.onload();
assert.deepEqual(Object.keys(commands), ["open-claims", "open-local-canvas", "stop-local-canvas"]);
assert.equal(commands["stop-local-canvas"].checkCallback(true), false);
await commands["open-claims"].callback();
assert.equal(revealed, leaf);
assert.deepEqual(loaded, ["obsidian"]);

async function openFromMenu(target) {
  const items = [];
  const item = { setTitle: title => (item.title = title, item), setIcon: () => item, onClick: click => (item.click = click, item) };
  menus[0]({ addItem: build => { build(item); items.push(item); } }, target);
  if (!items.length) return;
  assert.equal(item.title, "Open in local canvas");
  const count = notices.length;
  item.click();
  for (let i = 0; i < 300 && notices.length === count; i++) await new Promise(r => setTimeout(r, 50));
  return notices.at(-1);
}
assert.equal(await openFromMenu(new TFolder(".obsidian")), undefined);
// A missing CLI explains what to install without starting anything.
data.cli = join(desk, "no cli", "itholds");
instance.settings.cli = data.cli;
assert.match(await openFromMenu(folder), /Itholds CLI not found/);
assert.equal(opened.length, 0);
instance.settings.cli = "itholds canvas";
assert.match(await openFromMenu(folder), /absolute path/);
// The installed CLI opens the chosen folder after saving its open editor.
instance.settings.cli = cli;
saved.length = 0;
assert.match(await openFromMenu(folder), /Local canvas opened/);
assert.deepEqual([...new Set(loaded)], ["obsidian", "child_process", "fs"]);
assert.deepEqual(saved, [folder.path + "/sign.md"]);
assert.equal(opened.length, 1);
const link = new URL(opened[0]);
assert.equal(link.hostname, "127.0.0.1");
const map = await fetch(link.origin + "/api/map", { headers: { Authorization: "Bearer " + link.hash.slice("#session=".length) } });
assert.equal(map.status, 200);
assert.equal((await map.json()).files.length, 4);
assert.match(await openFromMenu(folder), /reopened/);
assert.deepEqual(opened, [opened[0], opened[0]]);
assert.equal(commands["stop-local-canvas"].checkCallback(true), true);
// Unloading the plugin expires the session.
for (const callback of unload) callback();
assert.equal(commands["stop-local-canvas"].checkCallback(true), false);
let closed = false;
for (let i = 0; i < 100 && !closed; i++) {
  await new Promise(r => setTimeout(r, 50));
  closed = await fetch(link.origin + "/").then(() => false, () => true);
}
assert.ok(closed, "Canvas server kept running after unload");
assert.deepEqual(tree(notes), before);
assert.ok(!readdirSync(desk).includes("x") && !readdirSync(join(desk, "My vault")).includes("x"));
rmSync(desk, { recursive: true, force: true });
