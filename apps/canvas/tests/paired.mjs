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
  // Undo groups typing into steps, follows the changed note and saves.
  const undo = page.getByLabel("Undo", { exact: true });
  const redo = page.getByLabel("Redo", { exact: true });
  const press = (keys) => page.keyboard.press(keys);
  const end = async (field) => {
    await field.click();
    await press("Control+End");
  };
  const saved = async () => {
    await expect(status).toContainText("Saved");
    await page.waitForTimeout(700);
    await expect(status).toContainText("Saved");
  };
  const price = "The booth lists **one** price.";
  await expect(undo).toHaveAttribute("aria-keyshortcuts", "Control+Z");
  await atom("fare").click();
  const fareText = page.getByLabel("Note body");
  await end(fareText);
  await page.keyboard.type(" Cash only.", { delay: 20 });
  await page.waitForTimeout(1200);
  await page.keyboard.type(" No cards.", { delay: 20 });
  await expect(fareText).toHaveValue(price + " Cash only. No cards.");
  await press("Control+z");
  await expect(fareText).toHaveValue(price + " Cash only.");
  await saved();
  expect(parseNote(read("fare")).body).toBe(price + " Cash only.");
  await press("Control+Shift+z");
  await expect(fareText).toHaveValue(price + " Cash only. No cards.");
  await press("Control+z");
  await press("Control+z");
  await expect(fareText).toHaveValue(price);
  await press("Control+y");
  await expect(fareText).toHaveValue(price + " Cash only.");
  // A new edit after undo drops the redo steps. A paste is its own step.
  await page.keyboard.type("!");
  await expect(redo).toBeDisabled();
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate(() => navigator.clipboard.writeText(" Pasted."));
  await press("Control+v");
  await expect(fareText).toHaveValue(price + " Cash only.! Pasted.");
  await press("Control+z");
  await expect(fareText).toHaveValue(price + " Cash only.!");
  await press("Control+Shift+z");
  await press("Control+z");
  // IME composition stays one step however long it takes.
  const cdp = await page.context().newCDPSession(page);
  await page.waitForTimeout(1100);
  for (const text of ["か", "かn", "かな"]) {
    await cdp.send("Input.imeSetComposition", {
      text,
      selectionStart: text.length,
      selectionEnd: text.length,
    });
    await page.waitForTimeout(1100);
  }
  await cdp.send("Input.insertText", { text: "かな" });
  await expect(fareText).toHaveValue(price + " Cash only.!かな");
  await press("Control+z");
  await expect(fareText).toHaveValue(price + " Cash only.!");
  // Undo crosses notes and selects the note it changes.
  await atom("notice").click();
  const noticeText = page.getByLabel("Note body");
  const noticeBody = parseNote(read("notice")).body;
  await end(noticeText);
  await page.keyboard.type(" Signed.");
  await press("Control+z");
  await expect(noticeText).toHaveValue(noticeBody);
  await press("Control+z");
  await expect(atom("fare")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Note body")).toHaveValue(price + " Cash only.");
  await saved();
  expect(parseNote(read("fare")).body).toBe(price + " Cash only.");
  expect(parseNote(read("notice")).body).toBe(noticeBody);
  // Keyboard nudges on the canvas merge into one layout step.
  const top = await atom("draft").evaluate((el) => el.style.top);
  await atom("draft").focus();
  for (let i = 0; i < 3; i++) await press("ArrowDown");
  await expect(atom("draft")).not.toHaveCSS("top", top);
  await undo.click();
  await expect(atom("draft")).toHaveCSS("top", top);
  await expect(atom("draft")).toHaveAttribute("aria-pressed", "true");
  await redo.click();
  await expect(atom("draft")).not.toHaveCSS("top", top);
  await undo.click();
  await expect(atom("draft")).toHaveCSS("top", top);
  await shot("undo-light");
  // A stale undo never overwrites an outside edit, and a reload clears
  // history so undo cannot bring back older folder contents.
  await atom("fare").click();
  await end(page.getByLabel("Note body"));
  await page.keyboard.type(" Exact change.");
  await saved();
  const outside = read("fare").replace("three shells", "four shells");
  write("fare", outside);
  await press("Control+z");
  await expect(status).toContainText(/Folder changed|Loaded from folder/, {
    timeout: 6000,
  });
  expect(read("fare")).toBe(outside);
  if ((await status.textContent()).includes("Folder changed")) {
    page.once("dialog", (d) => d.accept());
    await page.getByText("Load disk").click();
  }
  await expect(statement).toHaveValue("A single crossing costs four shells.");
  await expect(undo).toBeDisabled();
  await expect(redo).toBeDisabled();
  await press("Control+z");
  await page.waitForTimeout(800);
  expect(read("fare")).toBe(outside);
  // One-click layout moves only positions, stays in the browser and is a
  // single undo step.
  for (const [id, to] of [
    ["loop-a", "loop-b"],
    ["loop-b", "loop-a"],
  ])
    write(
      id,
      `---\nid: ${id}\ntitle: Loop\nclaim: A synthetic support cycle.\nlinks:\n  - type: supports\n    to: ${to}\n  - type: descriptive\n    to: fare\n    label: ${"a very long synthetic label ".repeat(8).trim()}\n---\n`,
    );
  await expect(atom("loop-b")).toBeVisible({ timeout: 6000 });
  const ids = ["draft", "fare", "notice", "sign", "loop-a", "loop-b"];
  const where = () =>
    Promise.all(
      ids.map((id) =>
        atom(id).evaluate((el) => [el.style.left, el.style.top].join()),
      ),
    );
  const files = () => ids.map(read).join("\n");
  const manual = await where();
  const contents = files();
  const writes = puts.length;
  const arrangeButton = page.getByLabel("Arrange notes", { exact: true });
  await arrangeButton.click();
  const arranged = await where();
  expect(arranged).not.toEqual(manual);
  const row = async (id) =>
    parseInt(await atom(id).evaluate((el) => el.style.top));
  expect(await row("sign")).toBeGreaterThan(await row("notice"));
  await expect(page.getByText(/^Arranged \d notes/)).toBeAttached();
  expect(await row("loop-b")).toBeGreaterThan(await row("loop-a"));
  const boxes = await page
    .locator(".atom")
    .evaluateAll((els) =>
      els.map((el) => [
        el.offsetLeft,
        el.offsetTop,
        el.offsetWidth,
        el.offsetHeight,
      ]),
    );
  for (const [i, [x, y, w, h]] of boxes.entries())
    for (const [u, v] of boxes.slice(i + 1))
      expect(Math.abs(x - u) >= w || Math.abs(y - v) >= h).toBe(true);
  expect(
    await viewport.evaluate((el) => [el.scrollLeft, el.scrollTop]),
  ).toEqual([0, 0]);
  await shot("arranged-light");
  await undo.click();
  expect(await where()).toEqual(manual);
  await redo.click();
  expect(await where()).toEqual(arranged);
  // Arranging an arranged map adds no step, so one undo restores the manual layout.
  await arrangeButton.click();
  await expect(page.getByText("Notes are already arranged.")).toBeAttached();
  await undo.click();
  expect(await where()).toEqual(manual);
  await redo.click();
  await page.waitForTimeout(900);
  expect(puts.length).toBe(writes);
  expect(files()).toBe(contents);
  await page.reload();
  await expect(status).toContainText("Saved");
  expect(await where()).toEqual(arranged);
  await expect(undo).toBeDisabled();
  const theme = () =>
    page.evaluate(() => document.documentElement.dataset.theme);
  const light = (await theme()) === "light";
  if (light) await page.locator("#theme").click();
  expect(await theme()).toBe("dark");
  await shot("arranged-dark");
  if (light) await page.locator("#theme").click();
  // The command palette searches notes and runs actions from the keyboard.
  const commandsButton = page.getByLabel("Commands", { exact: true });
  const dialog = page.getByRole("dialog", { name: "Commands" });
  const combo = page.getByRole("combobox", {
    name: "Search notes and commands",
  });
  const chosen = () =>
    combo.evaluate((el) =>
      document
        .getElementById(el.getAttribute("aria-activedescendant"))
        ?.getAttribute("aria-selected"),
    );
  const selected = page.locator('[role="option"][aria-selected="true"]');
  const ask = async (query) => {
    await press("Control+k");
    await expect(combo).toBeFocused();
    await page.keyboard.type(query);
  };
  await expect(commandsButton).toHaveAttribute(
    "aria-keyshortcuts",
    "Control+K",
  );
  await expect(commandsButton).toHaveAttribute("title", "Commands (Ctrl+K)");
  await atom("sign").focus();
  await press("Control+k");
  await expect(dialog).toBeVisible();
  await expect(combo).toBeFocused();
  await expect(combo).toHaveAttribute("aria-expanded", "true");
  const listId = await combo.getAttribute("aria-controls");
  await expect(page.locator("#" + listId)).toHaveAttribute("role", "listbox");
  await page.keyboard.type("notice");
  await expect(selected).toContainText("The noon ferry leaves from West Pier.");
  await expect(selected).toContainText("notice");
  expect(await chosen()).toBe("true");
  await press("ArrowDown");
  await expect(selected).not.toContainText("West Pier");
  await press("ArrowUp");
  await shot(
    "palette-desktop-" +
      (await page.locator("html").getAttribute("data-theme")),
  );
  await press("Enter");
  await expect(dialog).toBeHidden();
  await expect(statement).toHaveValue("The noon ferry leaves from West Pier.");
  await expect(page.locator("#page-title")).toBeFocused();
  // Opening and closing keeps an unsaved draft, its focus and its undo step.
  const draftField = page.getByLabel("Note body");
  const drafted = await draftField.inputValue();
  await end(draftField);
  await page.keyboard.type(" Draft");
  await press("Control+k");
  await expect(dialog).toBeVisible();
  await press("Escape");
  await expect(dialog).toBeHidden();
  await expect(draftField).toBeFocused();
  await expect(draftField).toHaveValue(drafted + " Draft");
  await press("Control+z");
  await expect(draftField).toHaveValue(drafted);
  // Enter while an input method composes does nothing.
  await commandsButton.click();
  await expect(combo).toBeFocused();
  await page.keyboard.type("theme");
  const html = page.locator("html");
  const initial = await html.getAttribute("data-theme");
  const flipped = initial === "dark" ? "light" : "dark";
  await combo.evaluate((el) =>
    el.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        isComposing: true,
        bubbles: true,
      }),
    ),
  );
  await expect(dialog).toBeVisible();
  await expect(html).toHaveAttribute("data-theme", initial);
  await press("Enter");
  await expect(html).toHaveAttribute("data-theme", flipped);
  await ask(initial + " theme");
  await shot("palette-desktop-" + flipped);
  await press("Enter");
  await expect(html).toHaveAttribute("data-theme", initial);
  // Undo is a command too, and it matches the toolbar state.
  const premise = page.getByLabel("Starting point");
  const accepted = await premise.isChecked();
  await premise.click();
  await expect(premise).toBeChecked({ checked: !accepted });
  await ask("undo");
  await expect(selected).toContainText("Ctrl+Z");
  await press("Enter");
  await expect(premise).toBeChecked({ checked: accepted });
  // Commands that open dialogs hand over focus, and the palette never opens
  // on top of another dialog.
  await ask("connect");
  await press("Enter");
  const connect = page.getByRole("dialog", { name: "Connect notes" });
  await expect(connect).toBeVisible();
  await press("Control+k");
  await expect(dialog).toBeHidden();
  await expect(connect).toBeVisible();
  await press("Escape");
  await ask("review proposal");
  await press("Enter");
  const review = page.getByRole("dialog", { name: "Review proposal" });
  await expect(review).toBeVisible();
  await expect(review.getByLabel("Proposal token")).toBeVisible();
  await press("Control+k");
  await expect(dialog).toBeHidden();
  await press("Escape");
  await expect(review).toBeHidden();
  await ask("zzzz no match");
  await expect(page.getByRole("option")).toHaveText([
    /Create claim “zzzz no match”/,
  ]);
  await press("Escape");
  await saved();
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
  // The toolbar undo works on mobile in the dark theme and saves.
  const undoBox = await undo.boundingBox();
  expect(undoBox.width >= 44 && undoBox.height >= 44).toBe(true);
  await undo.click();
  await expect(page.getByLabel("Statement", { exact: true })).toHaveValue(
    "New statement",
  );
  await saved();
  expect(read("A01")).toContain("New statement");
  await shot("undo-mobile-dark");
  await redo.click();
  await saved();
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
  const arrangeBox = await arrangeButton.boundingBox();
  expect(arrangeBox.width >= 44 && arrangeBox.height >= 44).toBe(true);
  // Create a claim from the palette on mobile in the dark theme.
  const commandsBox = await commandsButton.boundingBox();
  expect(commandsBox.width >= 44 && commandsBox.height >= 44).toBe(true);
  await commandsButton.click();
  await expect(combo).toBeFocused();
  await page.keyboard.type("Tide tables print weekly");
  await expect(selected).toHaveText(/Create claim “Tide tables print weekly”/);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await shot("palette-mobile-dark");
  await press("Escape");
  await expect(dialog).toBeHidden();
  await shot("header-mobile-dark");
  await commandsButton.click();
  await expect(combo).toBeFocused();
  await page.keyboard.type("Tide tables print weekly");
  await press("Enter");
  await expect(dialog).toBeHidden();
  await expect(page.getByLabel("Statement", { exact: true })).toHaveValue(
    "Tide tables print weekly",
  );
  await expect(page.getByLabel("Statement", { exact: true })).toBeFocused();
  await saved();
  expect(read("A02")).toContain("Tide tables print weekly");
  expect(read("outside")).toBe("ordinary Markdown");
  expect(read("sign")).toBe(disk);
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
  expect(
    await page.evaluate(() => localStorage.getItem("itholds.canvas.v1")),
  ).toBeNull();
  console.log(
    "Passed paired folder launch, keyboard, layout, note pages, link following, view switching, grouped undo and redo, stale undo, automatic layout, command palette, CLI, reload, external edits, conflict recovery, mobile and local requests.",
  );
} finally {
  await browser.close();
  server.kill();
  rmSync(vault, { recursive: true });
}
