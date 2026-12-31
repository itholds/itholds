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
        args: [serverPath, "--read-only", vault],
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
  // Expanded note pages: read, follow typed links, edit and switch views.
  const shots = process.env.ITHOLDS_SCREENSHOTS;
  const shot = async (name) =>
    shots && (await page.screenshot({ path: join(shots, name + ".png") }));
  const view = (name) => page.getByRole("button", { name, exact: true });
  const viewport = page.locator(".viewport");
  const aside = page.locator("aside");
  const statement = page.getByLabel("Statement", { exact: true });
  const zoomLabel = page.locator(".zoom button").nth(1);
  await page.setViewportSize({ width: 1280, height: 560 });
  await atom("sign").click();
  await expect(view("Both")).toHaveAttribute("aria-pressed", "true");
  const zoom = await zoomLabel.textContent();
  await page.getByLabel("Expand page").click();
  await expect(view("Page")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Collapse page")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(viewport).toBeHidden();
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  const rendered = page.getByLabel("Rendered note");
  await expect(rendered.locator("a, img, script")).toHaveCount(0);
  await shot("page-light");
  await rendered.getByRole("button", { name: "harbor notice" }).click();
  await expect(statement).toHaveValue("The noon ferry leaves from West Pier.");
  await expect(page.locator("#page-title")).toBeFocused();
  await expect(view("Page")).toHaveAttribute("aria-pressed", "true");
  await expect(aside.locator(".reason h3")).toHaveText("Why it shows Holds");
  const outgoing = aside.locator(".relation", { hasText: "Supports" });
  await expect(outgoing.locator("h4")).toHaveText("Supports");
  await expect(outgoing).toContainText("A supporter that holds");
  await expect(aside.locator(".relation h4")).toContainText([
    "Contradicted by",
    "Supports",
  ]);
  await outgoing.getByRole("button", { name: /^sign/ }).click();
  await expect(statement).toHaveValue(/^The boarding sign/);
  await expect(
    aside.locator(".relation", { hasText: "Supported by" }),
  ).toContainText("notice");
  await expect(aside.locator(".reason p")).toContainText("Supported by notice");
  // Reading position survives a trip to the canvas.
  await page.getByRole("button", { name: "Write", exact: true }).click();
  await aside.evaluate((el) => (el.scrollTop = el.scrollHeight));
  const scrolled = await aside.evaluate((el) => el.scrollTop);
  await shot("page-links-light");
  expect(scrolled > 0).toBe(true);
  await view("Canvas").click();
  await expect(aside).toBeHidden();
  await view("Page").click();
  await expect(aside).toBeVisible();
  expect(await aside.evaluate((el) => el.scrollTop)).toBe(scrolled);
  // Edits on the page reach the canvas, and survive switching before saving.
  await view("Both").click();
  await atom("fare").click();
  await page.getByLabel("Expand page").click();
  await statement.fill("A single crossing costs three shells.");
  const fareBody = page.getByLabel("Note body");
  await fareBody.fill("The booth lists **one** price.");
  await view("Canvas").click();
  await expect(atom("fare")).toContainText("three shells");
  await expect(atom("fare")).toHaveAttribute("aria-pressed", "true");
  await view("Both").click();
  await expect(statement).toHaveValue("A single crossing costs three shells.");
  await expect(fareBody).toHaveValue("The booth lists **one** price.");
  await expect(status).toContainText("Saved");
  const fare = parseNote(read("fare"));
  expect([fare.fields.claim, fare.body]).toEqual([
    "A single crossing costs three shells.",
    "The booth lists **one** price.",
  ]);
  // The canvas keeps its zoom and scroll position across views.
  await viewport.evaluate((el) => el.scrollTo(30, 20));
  const before = await viewport.evaluate((el) => [el.scrollLeft, el.scrollTop]);
  await view("Page").click();
  await view("Both").click();
  await expect(zoomLabel).toHaveText(zoom);
  expect(
    await viewport.evaluate((el) => [el.scrollLeft, el.scrollTop]),
  ).toEqual(before);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.locator("#theme").click();
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await shot("both-dark");
  await page.locator("#theme").click();
  await page.getByRole("button", { name: "Write", exact: true }).click();
  await page.setViewportSize({ width: 1280, height: 720 });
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
  await view("Canvas").click();
  await atom("notice").click();
  await expect(view("Page")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Expand page")).toBeHidden();
  for (const name of ["Preview", "Page", "Canvas", "Close page"]) {
    const box = await page
      .getByRole("button", { name, exact: true })
      .boundingBox();
    expect(box.height >= 44 && box.width >= 44).toBe(true);
  }
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await shot("page-mobile-dark");
  await page.getByRole("button", { name: "Close page" }).click();
  await expect(atom("notice")).toHaveAttribute("aria-pressed", "true");
  expect(read("outside")).toBe("ordinary Markdown");
  expect(read("sign")).toBe(disk);
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
  expect(
    await page.evaluate(() => localStorage.getItem("itholds.canvas.v1")),
  ).toBeNull();
  console.log(
    "Passed paired folder launch, keyboard, layout, note pages, link following, view switching, CLI, reload, external edits, conflict recovery, mobile and local requests.",
  );
} finally {
  await browser.close();
  server.kill();
  rmSync(vault, { recursive: true });
}
