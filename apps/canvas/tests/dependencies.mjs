// Dependency tracing and withdrawal preview against a running CLI canvas.
// Usage: node tests/dependencies.mjs [cli bundle or installed bin] [screenshot dir]
import { chromium, expect } from "@playwright/test";
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import { spawn, spawnSync } from "node:child_process";
import { createInterface } from "node:readline";

const cli = resolve(process.argv[2] ?? "../../packages/cli/dist/itholds.cjs");
const shots = process.argv[3] ?? process.env.ITHOLDS_SCREENSHOTS;
const vault = mkdtempSync(join(tmpdir(), "itholds-trace-"));
// Synthetic notes: a chain into a joint argument, a contradiction and a
// support cycle that holds nothing up on its own.
const notes = {
  base: ["The tide chart is current.", { itholdsAccepted: true, links: [["supports", "mid"]] }],
  mid: ["High water is at nine.", {}],
  other: ["The ramp floods at high water.", { itholdsAccepted: true }],
  goal: ["The ramp floods at nine.", { jointSupport: [["mid", "other"]], links: [["contradicts", "rumor"]] }],
  rumor: ["The ramp stays dry all day.", {}],
  "loop-a": ["The almanac agrees with the log.", { links: [["supports", "loop-b"]] }],
  "loop-b": ["The log agrees with the almanac.", { links: [["supports", "loop-a"], ["supports", "rumor"]] }],
};
const write = (id, text) => writeFileSync(join(vault, id + ".md"), text);
for (const [id, [claim, f]] of Object.entries(notes)) {
  const lines = ["---", "id: " + id, "title: " + id, "claim: " + claim];
  lines.push(f.links ? "links:" : "links: []");
  for (const [type, to] of f.links ?? []) lines.push("  - type: " + type, "    to: " + to);
  if (f.jointSupport) lines.push("jointSupport:", ...f.jointSupport.map((g) => "  - [" + g.join(", ") + "]"));
  if (f.itholdsAccepted) lines.push("itholdsAccepted: true");
  lines.push("---", "Synthetic note.", "");
  write(id, lines.join("\n"));
}
const files = () =>
  readdirSync(vault).sort().map((name) => name + "\n" + readFileSync(join(vault, name), "utf8")).join("\n");
const run = (...args) => {
  const command = cli.endsWith(".cjs") || cli.endsWith(".js") ? [process.execPath, [cli, ...args]] : [cli, args];
  return spawnSync(command[0], command[1], { encoding: "utf8" });
};
const impact = (id) => JSON.parse(run("impact", vault, id, "--json").stdout).changes;
const original = files();

const browser = await chromium.launch();
const [bin, args] = cli.endsWith(".cjs") || cli.endsWith(".js")
  ? [process.execPath, [cli, "canvas", vault, "--no-open"]]
  : [cli, ["canvas", vault, "--no-open"]];
const server = spawn(bin, args, { stdio: ["ignore", "pipe", "inherit"] });
try {
  const lines = createInterface({ input: server.stdout });
  const timer = setTimeout(() => server.kill(), 15000);
  const { value: launch } = await lines[Symbol.asyncIterator]().next();
  clearTimeout(timer);
  if (!launch) throw Error("CLI failed to start");
  const origin = new URL(launch).origin;
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const puts = [], external = [], errors = [];
  page.on("request", (r) => {
    if (new URL(r.url()).origin !== origin) external.push(r.method());
    if (r.method() === "PUT") puts.push(r.postDataJSON().files.map((f) => f.name));
  });
  page.on("pageerror", (e) => errors.push(e.name));
  await page.goto(launch).catch(() => {
    throw Error("Unable to load the CLI distribution");
  });
  const status = page.getByRole("status");
  await expect(status).toContainText("Saved");
  const atom = (id) => page.locator('[data-id="' + id + '"]');
  const aside = page.locator("aside");
  const bar = page.getByRole("group", { name: "Dependency trace" });
  const press = (k) => page.keyboard.press(k);
  const theme = () => page.locator("html").getAttribute("data-theme");
  const shot = async (name) =>
    shots && (await page.screenshot({ path: join(shots, "trace-" + name + "-" + (await theme()) + ".png") }));
  const roles = async () => {
    const out = {};
    for (const id of Object.keys(notes)) out[id] = await atom(id).getAttribute("data-trace");
    return out;
  };
  const undo = page.getByLabel("Undo", { exact: true });

  // Highlight upstream through the joint group and the chain behind it.
  await atom("goal").click();
  const highlight = aside.getByRole("button", { name: "Highlight dependencies" });
  await highlight.click();
  await expect(highlight).toHaveAttribute("aria-pressed", "true");
  await expect(bar).toContainText("goal · 3 upstream · 0 downstream");
  expect(await roles()).toEqual({
    base: "upstream", mid: "upstream", other: "upstream", goal: "source",
    rumor: "none", "loop-a": "none", "loop-b": "none",
  });
  await expect(atom("mid")).toContainText("Upstream");
  const upstream = aside.getByRole("list", { name: "Upstream" });
  await expect(upstream.getByRole("button")).toHaveText([
    /^mid.*Direct · joint support · Holds/, /^other.*Direct · joint support · Holds/, /^base.*2 steps away · Holds/,
  ]);
  expect(await page.locator('.wires g[data-trace="upstream"]').count()).toBe(3);
  await shot("upstream-desktop");

  // Following a dependency keeps the trace and explains the relationship.
  await upstream.getByRole("button", { name: /^base/ }).click();
  await expect(page.locator("#page-title")).toBeFocused();
  await expect(aside.locator(".trace-note")).toHaveText("Tracing goal. This note is upstream of it.");
  await expect(bar).toBeVisible();

  // A draft typed before previewing survives the preview and stays one undo step.
  const body = page.getByLabel("Note body");
  await body.click();
  await press("Control+End");
  await page.keyboard.type(" Draft");
  await aside.getByRole("button", { name: "Preview withdrawing base" }).click();
  const expected = impact("base");
  expect(expected).toEqual([
    { id: "mid", from: "Holds", to: "Gap" },
    { id: "goal", from: "Holds", to: "Gap" },
    { id: "rumor", from: "Doesn't hold", to: "Gap" },
  ].sort((a, b) => (a.id < b.id ? -1 : 1)));
  const changes = aside.getByRole("list", { name: "State changes" });
  await expect(changes.getByRole("button")).toHaveText(
    expected.map((c) => new RegExp("^" + c.id + ".*" + c.from + " → " + c.to + "$")),
  );
  await expect(bar).toContainText("base · 0 upstream · 2 downstream · 3 state changes");
  await expect(atom("goal")).toContainText("Downstream · Holds → Gap");
  await expect(atom("rumor")).toContainText("Doesn't hold → Gap");
  await expect(atom("base")).toContainText("Premise");
  await expect(atom("base")).toContainText("Withdrawn in preview");
  await expect(body).toHaveValue("Synthetic note.\n Draft");
  await shot("withdraw-desktop");
  await press("Control+z");
  await expect(body).toHaveValue("Synthetic note.\n");
  await expect(undo).toBeDisabled();
  await expect(changes.getByRole("button")).toHaveCount(3);
  await expect(status).toContainText("Saved");
  await page.waitForTimeout(800);
  expect(files()).toBe(original);

  // The preview follows live edits without saving anything of its own.
  await page.getByLabel("Starting point").uncheck();
  await expect(aside.getByText("No other note changes state.")).toBeVisible();
  await press("Control+z");
  await expect(page.getByLabel("Starting point")).toBeChecked();
  await expect(changes.getByRole("button")).toHaveCount(3);
  await expect(status).toContainText("Saved");
  await page.waitForTimeout(800);
  expect(files()).toBe(original);

  // Every changed note in the browser matches the CLI for every note.
  for (const id of Object.keys(notes)) {
    await atom(id).click();
    const preview = aside.getByRole("button", { name: "Preview withdrawing " + id });
    if ((await preview.getAttribute("aria-pressed")) !== "true") await preview.click();
    const cli = impact(id);
    if (cli.length)
      await expect(aside.getByRole("list", { name: "State changes" }).getByRole("button")).toHaveText(
        cli.map((c) => new RegExp("^" + c.id + ".*" + c.from + " → " + c.to + "$")),
      );
    else await expect(aside.getByText("No other note changes state.")).toBeVisible();
  }
  console.log("Browser and CLI impact agree for", Object.keys(notes).length, "notes");

  // Cycles show on both sides with a visible label.
  await atom("loop-a").click();
  await aside.getByRole("button", { name: "Highlight dependencies" }).click();
  await expect(aside.locator(".trace-note")).toContainText("In a support cycle with loop-b");
  expect(await roles()).toMatchObject({ "loop-a": "source", "loop-b": "cycle", rumor: "downstream", goal: "none" });
  await expect(atom("loop-b")).toContainText("Cycle");
  await shot("cycle-desktop");

  // Escape on the canvas clears the trace.
  await atom("loop-a").focus();
  await press("Escape");
  await expect(bar).toBeHidden();
  expect(await atom("goal").getAttribute("data-trace")).toBeNull();

  // Commands start a trace, keep focus and navigating from search keeps it.
  await atom("goal").click();
  await atom("goal").focus();
  const combo = page.getByRole("combobox", { name: "Search notes and commands" });
  await press("Control+k");
  await expect(combo).toBeFocused();
  await page.keyboard.type("highlight dependencies");
  await expect(page.locator('[role="option"][aria-selected="true"]')).toContainText("goal");
  await press("Enter");
  await expect(bar).toContainText("goal · 3 upstream");
  await expect(atom("goal")).toBeFocused();
  await body.click();
  await press("Control+End");
  await page.keyboard.type(" Kept");
  await press("Control+k");
  await page.keyboard.type("rumor");
  await press("Enter");
  await expect(page.locator("#page-title")).toBeFocused();
  await expect(page.getByLabel("Statement", { exact: true })).toHaveValue("The ramp stays dry all day.");
  await expect(aside.locator(".trace-note")).toHaveText("Tracing goal. This note is outside its support chain.");
  await expect(bar).toContainText("goal");
  await press("Control+k");
  await page.keyboard.type("preview withdrawing");
  await press("Enter");
  await expect(bar).toContainText("rumor · 2 upstream · 0 downstream · 0 state changes");
  await press("Control+k");
  await page.keyboard.type("goal");
  await press("Enter");
  await expect(body).toHaveValue("Synthetic note.\n Kept");
  await press("Control+z");
  await expect(body).toHaveValue("Synthetic note.\n");
  await expect(status).toContainText("Saved");

  // Dark theme on desktop, then both themes on mobile.
  await page.locator("#theme").click();
  await aside.getByRole("button", { name: "Preview withdrawing goal" }).click();
  await shot("withdraw-desktop");
  await page.setViewportSize({ width: 390, height: 844 });
  for (let i = 0; i < 2; i++) {
    await page.reload();
    await expect(status).toContainText("Saved");
    if ((await theme()) !== (i ? "dark" : "light")) await page.locator("#theme").click();
    await atom("base").click();
    const preview = aside.getByRole("button", { name: "Preview withdrawing base" });
    await expect(aside.getByRole("button", { name: "Highlight dependencies" })).toBeVisible();
    for (const b of [preview, aside.getByRole("button", { name: "Highlight dependencies" })]) {
      const box = await b.boundingBox();
      expect(box.width >= 44 && box.height >= 44).toBe(true);
    }
    await preview.click();
    await expect(aside.getByRole("list", { name: "State changes" }).getByRole("button")).toHaveCount(3);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await aside.evaluate((el) => el.querySelector(".dependencies").scrollIntoView());
    await shot("withdraw-mobile");
    await page.getByRole("button", { name: "Close page" }).click();
    await expect(bar).toBeVisible();
    const clear = page.getByLabel("Clear dependency trace");
    const box = await clear.boundingBox();
    expect(box.width >= 44 && box.height >= 44).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await shot("canvas-mobile");
    await clear.click();
    await expect(bar).toBeHidden();
  }
  await page.waitForTimeout(800);
  expect(files()).toBe(original);
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
  console.log("Passed dependency highlight, withdrawal preview, CLI impact parity, cycles, joint support, drafts, undo, commands, themes and mobile.");
} finally {
  await browser.close();
  server.kill();
  rmSync(vault, { recursive: true });
}
