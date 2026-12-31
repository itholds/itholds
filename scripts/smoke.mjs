import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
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
