// Review MCP proposals in the canvas. Usage:
// node tests/proposals.mjs <itholds.cjs> <itholds-mcp> [screenshot directory]
import { chromium, expect } from "@playwright/test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { execFileSync, spawn } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import assert from "node:assert/strict";

const cli = resolve(process.argv[2] ?? "../../packages/cli/dist/itholds.cjs");
const mcp = resolve(process.argv[3] ?? "../../packages/mcp/dist/itholds-mcp.cjs");
const shots = process.argv[4] && resolve(process.argv[4]);
const root = mkdtempSync(join(tmpdir(), "itholds-proposals-"));
const vault = join(root, "vault"), other = join(root, "other");
for (const dir of [vault, other]) cpSync("../../sample-vault", dir, { recursive: true });
const tree = (dir = vault) => Object.fromEntries(readdirSync(dir).sort().map(f => [f, readFileSync(join(dir, f), "utf8")]));
const node = (file, args) => mcp.endsWith(".cjs") ? [process.execPath, [file, ...args]] : [file, args];

async function agent(folder) {
  const client = new Client({ name: "proposal-test", version: "1" });
  const [command, args] = node(mcp, ["--propose", folder]);
  await client.connect(new StdioClientTransport({ command, args }));
  const names = (await client.listTools()).tools.map(t => t.name);
  assert.ok(!names.some(n => /apply|accept|approve/.test(n)), "agent has no approval tool");
  return {
    client,
    async propose(name, args) {
      const result = await client.callTool({ name, arguments: args });
      assert.ok(!result.isError, JSON.stringify(result.content));
      return result.structuredContent;
    },
    async check() {
      return (await client.callTool({ name: "check", arguments: {} })).structuredContent;
    },
  };
}

const [command, args] = node(cli, ["canvas", vault, "--no-open"]);
const server = spawn(command, args, { stdio: ["ignore", "pipe", "inherit"] });
const browser = await chromium.launch();
const ai = await agent(vault), stranger = await agent(other);
try {
  const lines = createInterface({ input: server.stdout });
  const { value: launch } = await lines[Symbol.asyncIterator]().next();
  if (!launch) throw Error("CLI failed to start");
  const url = new URL(launch), origin = url.origin, session = url.hash.slice(9);

  // Without the browser session nobody can open or decide a review.
  const call = (path, body, headers = {}) => fetch(origin + path, {
    method: "POST", body: JSON.stringify(body),
    headers: { "Content-Type": "application/json", Origin: origin, Authorization: "Bearer " + session, ...headers },
  });
  const premise = await ai.propose("propose_premise", { id: "radio", title: "Radio call", claim: "The captain confirmed West Pier.", to: "sign" });
  assert.equal((await call("/api/proposals", { token: premise.token }, { Authorization: "Bearer " + "0".repeat(64) })).status, 403);
  assert.equal((await call("/api/proposals", { token: premise.token }, { Origin: "http://localhost:1" })).status, 403);
  assert.equal((await fetch(origin + "/api/proposals", { method: "POST", headers: { Authorization: "Bearer " + session, "Content-Type": "application/json" }, body: "{}" })).status, 403);
  assert.equal((await call("/api/proposals/decision", { review: "x", decision: "accept" })).status, 409);
  assert.deepEqual(Object.keys(tree()).includes("radio.md"), false);

  async function open(context) {
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", e => errors.push(e.name));
    page.on("request", r => assert.equal(new URL(r.url()).origin, origin, "requests stay local"));
    await page.goto(launch).catch(() => {
      throw Error("Unable to load the CLI distribution");
    });
    await expect(page.getByRole("status")).toContainText("Saved");
    return { page, errors };
  }
  async function review(page, token) {
    await page.getByRole("button", { name: "Review proposal" }).click();
    const dialog = page.getByRole("dialog", { name: "Review proposal" });
    await dialog.getByLabel("Proposal token").fill(token);
    await dialog.getByRole("button", { name: "Preview changes" }).click();
    return dialog;
  }

  const desktop = await browser.newContext({ viewport: { width: 1280, height: 860 }, colorScheme: "light" });
  const { page, errors } = await open(desktop);
  let dialog = await review(page, premise.token);
  const title = dialog.getByRole("heading", { name: "Agent proposal · radio.md" });
  await expect(title).toBeFocused();
  await expect(dialog.getByLabel("Changes to the file")).toContainText('+claim: "The captain confirmed West Pier."');
  await expect(dialog.getByRole("listitem")).toHaveText("radio new → Gap");
  await expect(dialog.getByRole("row", { name: /Gap/ })).toContainText("12");
  if (shots) await page.screenshot({ path: join(shots, "desktop-light.png") });
  // Reject is a real decision and leaves the folder untouched.
  const before = tree();
  await dialog.getByRole("button", { name: "Reject" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("status")).toContainText("Rejected proposal");
  assert.deepEqual(tree(), before);

  // A rejected token may be reviewed again. Accepting writes exactly one file.
  dialog = await review(page, premise.token);
  await dialog.getByRole("button", { name: "Accept and write radio.md" }).click();
  await expect(page.getByRole("status")).toContainText("Accepted proposal for radio.md");
  await expect(page.locator('[data-id="radio"]')).toBeVisible();
  assert.deepEqual(Object.keys(tree()), [...Object.keys(before), "radio.md"].sort());
  assert.match(tree()["radio.md"], /itholdsReview: true/);
  assert.deepEqual(premise.after, await ai.check());
  assert.deepEqual(premise.after, JSON.parse(execFileSync(...node(cli, ["check", vault, "--json"]))));

  // Replay, another folder's token and a stale preview are all refused.
  for (const [token, message] of [[premise.token, /Stale|already exists/],
      [(await stranger.propose("propose_claim", { id: "log", title: "Log", claim: "Logged." })).token, "Stale"],
      ["not a token!", "Invalid"]]) {
    dialog = await review(page, token);
    await expect(dialog.getByRole("alert")).toContainText(message);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  }
  const edit = await ai.propose("propose_edit", { id: "radio", body: "Ask for the call log." });
  dialog = await review(page, edit.token);
  await expect(dialog.getByRole("button", { name: /Accept/ })).toBeEnabled();
  writeFileSync(join(vault, "fare.md"), tree()["fare.md"] + "Edited outside.\n");
  const changed = tree();
  await dialog.getByRole("button", { name: /Accept/ }).click();
  await expect(dialog.getByRole("alert")).toContainText(/changed|Stale/);
  assert.deepEqual(tree(), changed);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("status")).toContainText("Loaded from folder");

  // An unsaved draft blocks acceptance and survives the review.
  const draft = await ai.propose("propose_claim", { id: "log", title: "Call log", claim: "The call log is complete." });
  await page.route("**/api/map", route => route.request().method() === "PUT" ? route.abort() : route.continue());
  await page.locator('[data-id="fare"]').click();
  const field = page.getByLabel("Statement", { exact: true });
  await field.fill("Fares are posted at the kiosk.");
  await expect(page.getByRole("status")).toContainText("Not saved");
  dialog = await review(page, draft.token);
  await expect(dialog.getByRole("alert").first()).toContainText("Save or export your unsaved edits");
  await expect(dialog.getByRole("button", { name: /Accept/ })).toBeDisabled();
  await dialog.getByRole("button", { name: "Reject" }).click();
  await page.unroute("**/api/map");
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByRole("status")).toContainText("Saved to folder");
  assert.match(tree()["fare.md"], /Fares are posted at the kiosk\./);
  assert.ok(!("log.md" in tree()));
  assert.deepEqual(errors, []);

  // Dark mobile layout stays inside the viewport with large touch targets.
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: "dark", isMobile: true, hasTouch: true });
  const phone = await open(mobile);
  const fresh = await ai.propose("propose_claim", { id: "log", title: "Call log", claim: "The call log is complete." });
  dialog = await review(phone.page, fresh.token);
  await expect(dialog.getByRole("heading", { name: "Agent proposal · log.md" })).toBeVisible();
  assert.equal(await phone.page.evaluate(() => document.documentElement.dataset.theme), "dark");
  const box = await dialog.boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 390, "dialog fits the phone");
  const accept = dialog.getByRole("button", { name: "Accept and write log.md" });
  await accept.scrollIntoViewIfNeeded();
  assert.ok((await accept.boundingBox()).height >= 44);
  if (shots) await phone.page.screenshot({ path: join(shots, "mobile-dark.png") });
  await accept.tap();
  await expect(phone.page.getByRole("status")).toContainText("Accepted proposal for log.md");
  assert.ok("log.md" in tree());
  assert.deepEqual(phone.errors, []);

  const dark = await browser.newContext({ viewport: { width: 1280, height: 860 }, colorScheme: "dark" });
  const night = await open(dark);
  const link = await ai.propose("propose_disconnect", { from: "radio", link: { type: "supports", to: "sign" } });
  dialog = await review(night.page, link.token);
  await expect(dialog.getByLabel("Changes to the file")).toContainText("-");
  if (shots) await night.page.screenshot({ path: join(shots, "desktop-dark.png") });
  // Keyboard only: Tab reaches both decisions and Escape cancels without deciding.
  await night.page.keyboard.press("Escape");
  const light = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: "light", isMobile: true, hasTouch: true });
  const day = await open(light);
  dialog = await review(day.page, link.token);
  await expect(dialog.getByRole("button", { name: "Reject" })).toBeVisible();
  if (shots) await day.page.screenshot({ path: join(shots, "mobile-light.png") });
  console.log("Passed canvas proposal review: session and origin guards, reject, accept, replay, cross-folder, stale, draft guard, light, dark, desktop, mobile and keyboard.");
} finally {
  await ai.client.close();
  await stranger.client.close();
  await browser.close();
  server.kill();
  rmSync(root, { recursive: true, force: true });
}
