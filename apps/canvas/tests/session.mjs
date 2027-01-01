import { chromium, expect } from "@playwright/test";

const bundle = await Bun.build({
  entrypoints: ["tests/session.tsx"],
  target: "browser",
  define: { "process.env.NODE_ENV": '"production"' },
});
if (!bundle.success) throw new AggregateError(bundle.logs);
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.route("https://canvas.test/**", (route) =>
    route.fulfill({ contentType: "text/html", body: '<div id="root"></div>' }),
  );
  const statement = page.getByLabel("Statement", { exact: true });
  const script = await bundle.outputs[0].text();
  const open = async (path) => {
    await page.goto("https://canvas.test/" + path);
    await page.addScriptTag({ content: script });
  };
  await open("");
  await statement.fill("The bridge is open.");
  const stored = () => page.evaluate(() => localStorage.getItem("itholds.canvas.v1"));
  const original = await stored();
  expect(original).toContain("The bridge is open.");
  await open("session");
  await expect(statement).toHaveValue("The bridge is closed.");
  await expect(page.getByText("Review proposal")).toHaveCount(0);
  await statement.fill("The bridge opens tomorrow.");
  const status = page.getByRole("status");
  await expect(status).toHaveText("The bridge opens tomorrow.");
  const edits = await status.getAttribute("data-edits");
  const title = page.getByLabel("Title", { exact: true });
  await title.pressSequentially("Title");
  await expect(title).toHaveValue("Title");
  await title.press("ControlOrMeta+z");
  await expect(title).toHaveValue("");
  await expect(statement).toHaveValue("The bridge opens tomorrow.");
  await expect(status).toHaveAttribute("data-edits", edits);
  await statement.press("ControlOrMeta+z");
  await expect(statement).toHaveValue("The bridge is closed.");
  await expect(status).toHaveText("The bridge is closed.");
  expect(await stored()).toBe(original);
  await open("");
  await page.getByRole("button", { name: "All notes" }).click();
  await page.getByRole("dialog").getByText(/The bridge is open/).click();
  await expect(statement).toHaveValue("The bridge is open.");
  expect(await stored()).toBe(original);
} finally {
  await browser.close();
}
