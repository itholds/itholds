import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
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

const denied = spawnSync(server, ["--write", vault], {
  cwd, timeout: 5000, env: { ...process.env, ITHOLDS_SOURCE_WRITES: "enabled" },
});
assert.equal(denied.status, 2);
assert.match(denied.stderr.toString(), /Usage/);

const client = new Client({ name: "archive-test", version: "1" });
try {
  await client.connect(new StdioClientTransport({ command: server, args: [vault], cwd }));
  assert.equal(client.getServerVersion().version, version("mcp"));
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(t => t.name).sort(), ["check", "impact", "list_claims", "read_claim"]);
  assert.ok(tools.every(t => t.annotations.readOnlyHint && !t.annotations.openWorldHint));
  const call = async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args });
    assert.ok(!result.isError);
    return result.structuredContent;
  };
  assert.equal((await call("list_claims")).claims.length, 4);
  assert.equal((await call("read_claim", { id: "notice" })).id, "notice");
  for (const name of ["check", "impact"]) {
    const ids = name === "impact" ? ["draft"] : [];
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
  assert.deepEqual(tools.map(t => t.name).sort(), ["check", "find_gaps", "impact", "list_claims", "propose_claim",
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

// Load the distributed CommonJS file using only the host API it needs at startup.
const host = { Plugin: class {}, ItemView: class {} };
const mod = { exports: {} };
runInNewContext(readFileSync(plugin + "/main.js", "utf8"), {
  module: mod, exports: mod.exports, require(name) { assert.equal(name, "obsidian"); return host; },
});
const instance = new mod.exports.default();
let view, command, revealed;
const leaf = { async setViewState(state) { assert.equal(state.type, view); } };
instance.app = { workspace: {
  getLeavesOfType: () => [], getRightLeaf: () => leaf, revealLeaf: target => { revealed = target; },
} };
instance.registerView = (name, factory) => {
  view = name;
  assert.equal(factory(leaf).getViewType(), name);
};
instance.addCommand = value => { command = value; };
instance.onload();
assert.equal(view, "itholds-claims");
assert.equal(command.id, "open-claims");
await command.callback();
assert.equal(revealed, leaf);
