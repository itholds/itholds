import { strFromU8, unzipSync } from "fflate";
import { parse } from "yaml";
import { createRequire } from "node:module";
import { chromium, expect } from "@playwright/test";
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  copyFileSync,
  rmSync,
} from "node:fs";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import { spawn, spawnSync } from "node:child_process";
import { createInterface } from "node:readline";
function parseNote(text) {
  const [, header, body] = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  return { fields: parse(header), body };
}
const cli = resolve(process.argv[2] ?? "../../packages/cli/dist/itholds.cjs");
const vault = mkdtempSync(join(tmpdir(), "itholds-paired-"));
const read = (name) => readFileSync(join(vault, name + ".md"), "utf8");
const write = (name, text) => writeFileSync(join(vault, name + ".md"), text);
for (const id of ["draft", "fare", "notice", "sign"])
  copyFileSync("../../sample-vault/" + id + ".md", join(vault, id + ".md"));
write("outside", "ordinary Markdown");
write(
  "draft",
  read("draft")
    .replace("id: draft", "other:   'keep me'\nid: draft")
    .replaceAll("\n", "\r\n"),
);
const original = read("draft");
const browser = await chromium.launch();
const server = spawn(process.execPath, [cli, "canvas", vault, "--no-open"], {
  stdio: ["ignore", "pipe", "inherit"],
});
try {
  const lines = createInterface({ input: server.stdout });
  const timer = setTimeout(() => server.kill(), 15000);
  const { value: launch } = await lines[Symbol.asyncIterator]().next();
  clearTimeout(timer);
  if (!launch) throw Error("CLI failed to start");
  const origin = new URL(launch).origin;
  const page = await browser.newPage();
  const puts = [],
    external = [];
  page.on("request", (r) => {
    if (new URL(r.url()).origin !== origin) external.push(r.method());
    if (r.method() === "PUT")
      puts.push(r.postDataJSON().files.map((f) => f.name));
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.name));
  await page.goto(launch).catch(() => {
    throw Error("Unable to load the CLI distribution");
  });
  const status = page.getByRole("status");
  const atom = (id) => page.locator('[data-id="' + id + '"]');
  await expect(status).toContainText("Saved");
  expect(page.url() === origin + "/").toBe(true);
  await page.evaluate(async () => {
    for (const face of document.fonts) await face.load();
  });
  expect(await page.evaluate(() => document.fonts.size)).toBe(2);
  await expect(atom("notice")).toContainText("Conflict");
  await atom("draft").focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(850);
  expect(puts).toEqual([]);
  await page.getByLabel("Starting point").uncheck();
  await expect(status).toContainText("Saved");
  expect(read("draft")).toBe(
    original.replace("itholdsAccepted: true", "itholdsAccepted: false"),
  );
  expect(puts).toEqual([["draft.md"]]);
  await page.reload();
  await expect(atom("sign")).toContainText("Holds");
  await expect(atom("draft")).toHaveCSS("left", "122px");
  const check = spawnSync(process.execPath, [cli, "check", vault, "--json"], {
    encoding: "utf8",
  });
  const report = JSON.parse(check.stdout);
  expect(report.claims.find((c) => c.id === "sign").state).toBe("Holds");
  if (process.argv[3]) {
    const serverPath = resolve(process.argv[3]);
    const sdk = createRequire(serverPath);
    const { Client } = sdk("@modelcontextprotocol/sdk/client/index.js");
    const { StdioClientTransport } = sdk(
      "@modelcontextprotocol/sdk/client/stdio.js",
    );
    const client = new Client({ name: "paired-test", version: "1" });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [serverPath, vault],
      }),
    );
    try {
      const result = await client.callTool({ name: "check", arguments: {} });
      expect(result.structuredContent.claims).toEqual(report.claims);
      console.log("MCP and CLI agree");
    } finally {
      await client.close();
    }
  }
  // The entire board must remain recoverable when a different note conflicts.
  const longNames = ["x".repeat(178), "y".repeat(252), "界".repeat(84)];
  for (const [i, name] of longNames.entries())
    write(
      name,
      `---\nid: extra${i}\ntitle: Extra\nclaim: Unrelated\nlinks: []\n---\nBody ${i}`,
    );
  write("sign", read("sign").replace("The boarding sign", "The revised sign"));
  await expect(atom("sign")).toContainText("revised", { timeout: 6000 });
  await atom("sign").click();
  const body = page.getByLabel("Note body");
  await body.fill("Local draft");
  const disk = read("sign") + "\nOutside edit";
  write("sign", disk);
  await expect(status).toContainText("Folder changed");
  await expect(body).toHaveValue("Local draft");
  expect(read("sign")).toBe(disk);
  await page.reload();
  await expect(status).toContainText("Recovered");
  await expect(page.getByText("Retry", { exact: true })).toHaveCount(0);
  await atom("sign").click();
  await expect(body).toHaveValue("Local draft");
  const download = page.waitForEvent("download");
  await page.getByText("Export draft").click();
  const zip = unzipSync(readFileSync(await (await download).path()));
  expect(parseNote(strFromU8(zip["sign.md"]))).toEqual({
    fields: parseNote(disk).fields,
    body: "Local draft",
  });
  for (const name of longNames)
    expect(parseNote(strFromU8(zip[name + ".md"]))).toEqual(
      parseNote(read(name)),
    );
  page.once("dialog", (d) => d.accept());
  await page.getByText("Load disk").click();
  await expect(body).toHaveValue(/Outside edit/);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByLabel("Add atom", { exact: true }).click();
  await page
    .getByLabel("Statement", { exact: true })
    .fill("New synthetic note");
  await expect(status).toContainText("Saved");
  expect(read("A01")).toContain("New synthetic note");
  expect(read("outside")).toBe("ordinary Markdown");
  expect(read("sign")).toBe(disk);
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
  expect(
    await page.evaluate(() => localStorage.getItem("itholds.canvas.v1")),
  ).toBeNull();
  console.log(
    "Passed paired folder launch, keyboard, layout, CLI, reload, external edits, conflict recovery, mobile and local requests.",
  );
} finally {
  await browser.close();
  server.kill();
  rmSync(vault, { recursive: true });
}
