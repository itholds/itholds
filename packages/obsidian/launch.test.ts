import { afterAll, expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Canvases, cliCommand, exitError, folderPath, guidance, type Host } from "./launch";

const work = realpathSync(mkdtempSync(join(tmpdir(), "itholds launch ")));
afterAll(() => rmSync(work, { recursive: true, force: true }));
const realpath = (path: string) => realpathSync.native(path);
const url = "http://127.0.0.1:4321/#session=" + "ab".repeat(32);

// Each fake CLI is a Node script that records its arguments next to itself.
function fake(name: string, body: string) {
  const path = join(work, name);
  writeFileSync(path, `#!${process.execPath}\nconst fs = require("node:fs");\n` +
    `fs.writeFileSync(${JSON.stringify(path + ".args")}, JSON.stringify(process.argv.slice(2)));\n${body}\n`);
  chmodSync(path, 0o755);
  return path;
}

function harness() {
  const opened: string[] = [], notices: string[] = [];
  const host: Host = { spawn, realpath, open: link => void opened.push(link) };
  return { opened, notices, canvases: new Canvases(host, message => void notices.push(message)) };
}

test("the CLI setting is the bare command or one absolute executable path", () => {
  expect(cliCommand("")).toBe("itholds");
  expect(cliCommand("  itholds ")).toBe("itholds");
  expect(cliCommand("/opt/node tools/bin/itholds")).toBe("/opt/node tools/bin/itholds");
  expect(cliCommand("C:\\Tools\\itholds.exe")).toBe("C:\\Tools\\itholds.exe");
  for (const bad of ["itholds canvas", "./itholds", "bin/itholds", "~/bin/itholds", "/bin/x\n/bin/y", "npx"])
    expect(() => cliCommand(bad)).toThrow(guidance.setting);
});

test("folders stay inside the vault and avoid hidden or linked paths", () => {
  const vault = join(work, "My vault");
  mkdirSync(join(vault, "Field notes", "Trip 2"), { recursive: true });
  mkdirSync(join(vault, ".obsidian"));
  mkdirSync(join(work, "outside"));
  symlinkSync(join(work, "outside"), join(vault, "linked"));
  expect(folderPath(vault, "/", realpath)).toBe(vault);
  expect(folderPath(vault, "Field notes/Trip 2", realpath)).toBe(join(vault, "Field notes", "Trip 2"));
  for (const bad of [".obsidian", "Field notes/../..", "../outside", "Field notes//Trip 2", "Missing", "a\\b"])
    expect(() => folderPath(vault, bad, realpath)).toThrow(guidance.folder);
  expect(() => folderPath(vault, "linked", realpath)).toThrow("symlink");
});

test("opens the printed URL, passes the folder as one argument and reuses the session", async () => {
  const cli = fake("good cli", `console.log(${JSON.stringify(url)}); setInterval(() => {}, 1000);`);
  const folder = join(work, "notes $(touch pwned) ; 'quoted' & more");
  mkdirSync(folder);
  const { opened, notices, canvases } = harness();
  expect(await canvases.open(cli, folder)).toBe("started");
  expect(JSON.parse(readFileSync(cli + ".args", "utf8"))).toEqual(["canvas", folder, "--no-open"]);
  expect(existsSync(join(work, "pwned"))).toBe(false);
  expect(await canvases.open(cli, folder)).toBe("reopened");
  expect(opened).toEqual([url, url]);
  expect(canvases.running(folder)).toBe(true);
  canvases.stop();
  expect(canvases.count).toBe(0);
  await Bun.sleep(100);
  expect(notices).toEqual([]);
});

test("missing, non-executable and outdated CLIs explain what to install or set", async () => {
  const { canvases, opened } = harness();
  const plain = join(work, "plain file");
  writeFileSync(plain, "");
  const old = fake("old cli", `console.error("itholds: Unknown option '--no-open'. To specify a positional argument starting with a '-'"); process.exit(2);`);
  await expect(canvases.open(join(work, "absent", "itholds"), work)).rejects.toThrow(guidance.missing);
  await expect(canvases.open(plain, work)).rejects.toThrow(guidance.denied);
  await expect(canvases.open(old, work)).rejects.toThrow(guidance.old);
  expect(exitError("/usr/bin/env: 'node': No such file or directory\n")).toBe(guidance.node);
  expect(opened).toEqual([]);
  expect(canvases.count).toBe(0);
});

test("CLI refusals and unexpected output never open a browser", async () => {
  const { canvases, opened } = harness();
  const refuse = fake("refusing cli", `console.error("itholds: Expected an accessible notes folder without a symlink."); process.exit(2);`);
  const noisy = fake("noisy cli", `console.log("http://example.com/#session=x"); setInterval(() => {}, 1000);`);
  await expect(canvases.open(refuse, work)).rejects.toThrow("itholds: Expected an accessible notes folder");
  await expect(canvases.open(noisy, work)).rejects.toThrow("Unexpected output");
  expect(opened).toEqual([]);
  await Bun.sleep(100);
  expect(canvases.count).toBe(0);
});

test("a canvas that stops on its own is reported once", async () => {
  const cli = fake("crashing cli", `console.log(${JSON.stringify(url)}); setTimeout(() => { console.error("itholds: Canvas server unavailable."); process.exit(2); }, 50);`);
  const { canvases, notices } = harness();
  expect(await canvases.open(cli, work)).toBe("started");
  await Bun.sleep(400);
  expect(notices).toEqual(["The local canvas stopped. itholds: Canvas server unavailable."]);
  expect(canvases.running(work)).toBe(false);
});
