import { expect, test } from "bun:test";
import { unzipSync, strFromU8 } from "fflate";
import {
  archive,
  evaluate,
  note,
  readFiles,
  restore,
  sample,
} from "../app/model";
import { decode, encode } from "../folder/markdown";

test("joint support uses the workspace rules and can be restored", () => {
  const board = restore(JSON.stringify(sample));
  expect(evaluate(board.notes).claims.A03.state).toBe("Holds");
  board.notes[0].claim.itholdsAccepted = false;
  expect(evaluate(board.notes).claims.A03.state).toBe("Gap");
  expect(evaluate(sample.notes).claims.A03.state).toBe("Holds");
  expect(() => evaluate([...board.notes, board.notes[0]])).toThrow();
});

test("a single edit preserves CRLF, unknown fields and body bytes", () => {
  const content = [
    "---",
    "id: a",
    "title: Example",
    "claim: Some text",
    "links: []",
    "custom:   'unchanged'",
    "itholdsAccepted: true",
    "---",
    "Body",
    "",
  ].join("\r\n");
  const file = { name: "a.md", content };
  const edited = decode(file);
  edited.claim.itholdsAccepted = false;
  expect(encode(edited, file).content).toBe(content.replace("true", "false"));
  edited.extra.custom = "unexpected";
  expect(() => encode(edited, file)).toThrow();
});

test("ZIP and disk round trips preserve arbitrary Markdown as text", () => {
  const n = note("a", "Example", "<em>Text</em>\n", { itholdsAccepted: true });
  const file = encode(n);
  expect(decode(file)).toEqual(n);
  const zip = unzipSync(archive([n]));
  expect(Object.keys(zip)).toEqual([file.name]);
  expect(strFromU8(zip[file.name])).toBe(file.content);
  expect(() => encode({ ...n, body: "\ud800" }, file)).toThrow();
});

test("a recovered board cannot introduce traversal or invalid layouts", () => {
  const board = structuredClone(sample);
  board.notes[0].file = "../a.md";
  expect(() => restore(JSON.stringify(board))).toThrow();
  expect(() => restore(JSON.stringify({ ...sample, positions: {} }))).toThrow();
});

test("import, recovery and ZIP use the same UTF-8 filename limit", async () => {
  const content = encode(note("a", "Example")).content;
  for (const stem of [
    "x".repeat(178),
    "x".repeat(252),
    "界".repeat(84),
    "🌙".repeat(63),
  ]) {
    const name = stem + ".md";
    const board = await readFiles([new File([content], name)]);
    const restored = restore(JSON.stringify(board));
    expect(Object.keys(unzipSync(archive(restored.notes)))).toEqual([name]);
  }
});

test("oversize, malformed and unsafe paths cannot enter drafts or ZIPs", async () => {
  const board = structuredClone(sample);
  const content = encode(board.notes[0]).content;
  for (const name of [
    "x".repeat(253) + ".md",
    "界".repeat(84) + "x.md",
    "../a.md",
    "a\\b.md",
    "a/b.md",
    ".hidden.md",
    "a:b.md",
    "con.md",
    "LPT9 .md",
    "a\n.md",
    "a.MD",
    "a\ud800.md",
  ]) {
    board.notes[0].file = name;
    expect(() => restore(JSON.stringify(board))).toThrow();
    expect(() => archive(board.notes)).toThrow();
    const file = new File([content], name);
    if (file.name === name) await expect(readFiles([file])).rejects.toThrow();
  }
});
