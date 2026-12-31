import { expect, test } from "bun:test";
import { linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { notebookReader } from "./notebook";
import { preview } from "./proposals";

test("all previews stay in memory and reject unknown inputs and ambiguous links", () => {
  const root = mkdtempSync(join(tmpdir(), "itholds-preview-"));
  try {
    const source = "---\nid: rain\ntitle: Rain\nclaim: Rain.\nlinks: []\n---\n";
    const path = join(root, "rain.md");
    writeFileSync(path, source);
    writeFileSync(join(root, "wet.md"), source.replace("id: rain", "id: wet"));
    const read = notebookReader(root);
    const book = read(true);
    const connect = (link: object) => preview(book, { name: "propose_connect", args: { from: "rain", link } });
    for (const type of ["partly_supports", "supports", "contradicts", "descriptive"]) {
      const link = { type, to: "wet", ...(type === "descriptive" && { label: "context" }) };
      expect(connect(link).result.diff).toContain(type);
    }
    expect(readFileSync(path, "utf8")).toBe(source);
    for (const link of [{ type: "descriptive", to: "wet" }, { type: "unknown", to: "wet" },
      { type: "supports", to: "unknown" }, { type: "supports", to: "wet", itholdsReview: false }])
      expect(() => connect(link)).toThrow();
    for (const args of [{ id: "rain", title: "" }, { id: "rain", body: "\ud800" },
      { id: "rain", claim: "Assume.", itholdsAccepted: true }, { id: "rain", path: "../escape" }])
      expect(() => preview(book, { name: "propose_edit", args })).toThrow();
    writeFileSync(path, source.replace("[]", "[{type: supports, to: wet}, {type: supports, to: wet}]"));
    expect(() => preview(read(true), { name: "propose_disconnect", args: {
      from: "rain", link: { type: "supports", to: "wet" },
    } })).toThrow("one matching");
    mkdirSync(join(root, "new.md"));
    expect(() => preview(read(true), { name: "propose_claim", args: {
      id: "new", title: "New", claim: "New.",
    } })).toThrow("exists");
    linkSync(path, join(root, "alias.md"));
    expect(() => read(true)).toThrow("Hard-linked");
    rmSync(join(root, "alias.md"));
    symlinkSync(root, join(root, "alias"));
    expect(() => notebookReader(join(root, "alias"))).toThrow();
    expect(() => read(true)).toThrow("symlinks");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
