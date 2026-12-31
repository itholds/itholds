import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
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
