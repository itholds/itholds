import { createHash, randomBytes } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { ClaimSchema, formatNote, GraphSchema, missingReferences, parseNote, report, toClaims } from "itholds-engine";
import type { Book } from "./notebook";
import { appendLink, editNote, removeLink } from "./writes";

const { id, title, claim, links } = ClaimSchema.shape;
const [typed, descriptive] = links.element.options;
const link = z.discriminatedUnion("type", [
  typed.omit({ itholdsReview: true }), descriptive.omit({ itholdsReview: true }),
]);
const create = z.strictObject({ id, title, claim, body: z.string().optional() });
const edge = z.strictObject({ from: id, link });
export const operations = {
  propose_claim: { description: "Draft an unaccepted claim.", schema: create },
  propose_premise: { description: "Draft a new unaccepted premise supporting an existing claim.",
    schema: create.extend({ to: id }) },
  propose_edit: { description: "Replace selected fields. Changing claim text clears saved acceptance.",
    schema: create.partial({ title: true, claim: true }) },
  propose_connect: { description: "Add a typed link to an existing target.", schema: edge },
  propose_disconnect: { description: "Remove one unique matching outgoing link.", schema: edge },
};

type Operation = { [K in keyof typeof operations]: { name: K; args: z.infer<typeof operations[K]["schema"]> } }[keyof typeof operations];

function parseOperation(value: unknown): Operation {
  const { name, args } = z.strictObject({ name: z.string(), args: z.unknown() }).parse(value);
  if (!Object.hasOwn(operations, name)) throw Error("Unknown proposal");
  const schema = operations[name as keyof typeof operations].schema;
  return { name, args: schema.parse(args) } as Operation;
}

function render(book: Book, op: Operation) {
  if (op.name === "propose_claim" || op.name === "propose_premise") {
    const { id, title, claim, body } = op.args;
    if (book.pages.has(id)) throw Error("Claim already exists");
    const file = id + ".md";
    book.available(file);
    const links = [];
    if (op.name === "propose_premise") {
      if (!book.pages.has(op.args.to)) throw Error("Unknown conclusion");
      links.push({ type: "supports" as const, to: op.args.to, itholdsReview: true });
    }
    return { file, source: formatNote({ id, title, claim, links, itholdsReview: true }, body ?? ""), create: true };
  }
  const target = op.name === "propose_edit" ? op.args.id : op.args.from;
  const page = book.pages.get(target);
  if (!page) throw Error("Unknown claim");
  const file = page.file;
  const original = book.snapshot.get(file)!.bytes.toString("utf8");
  if (op.name === "propose_edit")
    return { file, source: editNote(original, op.args), create: false };

  const { link } = op.args;
  const matches = parseNote(original).claim.links.flatMap(({ itholdsReview, ...other }, i) =>
    isDeepStrictEqual(link, other) ? [i] : []);
  if (op.name === "propose_disconnect") {
    if (matches.length !== 1) throw Error("Expected one matching link");
    return { file, source: removeLink(original, matches[0]), create: false };
  }
  if (!book.pages.has(link.to) || matches.length) throw Error("Unknown target or duplicate link");
  return { file, source: appendLink(original, { ...link, itholdsReview: true }), create: false };
}

// One whole-file hunk. Keep CRs and distinguish a missing final newline.
function diff(file: string, old: string, source: string) {
  const lines = (s: string) => s.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const a = lines(old), b = lines(source);
  let start = 0, end = 0;
  while (start < a.length && a[start] === b[start]) start++;
  while (end < Math.min(a.length, b.length) - start && a.at(-1 - end) === b.at(-1 - end)) end++;
  const emit = (prefix: string, rows: string[]) => rows.map(line =>
    prefix + line + (line.endsWith("\n") ? "" : "\n\\ No newline at end of file\n")).join("");
  return `--- ${old ? "a/" + file : "/dev/null"}\n+++ b/${file}\n@@ -${old ? 1 : 0},${a.length} +1,${b.length} @@\n` +
    emit(" ", a.slice(0, start)) + emit("-", a.slice(start, a.length - end)) +
    emit("+", b.slice(start, b.length - end)) + emit(" ", b.slice(b.length - end));
}

export function preview(book: Book, value: unknown) {
  const operation = parseOperation(value);
  const { file, source, create } = render(book, operation);
  if (Buffer.from(source).toString() !== source) throw Error("Expected valid Unicode text");
  const next = parseNote(source, file);
  const claims = toClaims(book.graph).filter(c => c.id !== next.claim.id);
  claims.push(next.claim);
  const pages = new Map(book.pages).set(next.claim.id, { file, body: next.body, extra: next.extra });
  const path = (id: string) => pages.get(id)!.file;
  claims.sort((a, b) => path(a.id) < path(b.id) ? -1 : 1);
  const graph = GraphSchema.parse(claims);
  const before = report(book);
  const after = report({ graph, pages, skipped: book.skipped, gaps: missingReferences(graph, path) });
  const patch = diff(file, book.snapshot.get(file)?.bytes.toString("utf8") ?? "", source);
  const result = { version: 1, author: "agent", file, diff: patch, before, after };
  const digest = createHash("sha256").update(JSON.stringify([book.fingerprint(), operation, source, result])).digest("hex");
  const token = Buffer.from(JSON.stringify({ operation, digest })).toString("base64url");
  return { result: { ...result, token }, apply: () => book.commit(file, source, create) };
}

export async function review(read: (capture: boolean) => Book) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw Error("Review requires an interactive terminal");
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const token = await terminal.question("Paste proposal token: ");
    if (!/^[\w-]+$/.test(token)) throw Error("Invalid token");
    const { operation } = JSON.parse(Buffer.from(token, "base64url").toString("utf8"));
    const { result, apply } = preview(read(true), operation);
    if (result.token !== token) throw Error("Stale or invalid proposal");
    const { diff, before, after } = result;
    // Escape control characters, including terminal commands and bidi overrides.
    const safe = (text: string) => text.replaceAll("\\", "\\\\").replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, c =>
      c === "\n" ? c : "\\u{" + c.codePointAt(0)!.toString(16) + "}");
    console.log("Agent proposal (untrusted Markdown)\n" + safe(diff));
    console.log(safe(JSON.stringify({ before, after }, null, 2)));
    const code = randomBytes(4).toString("hex");
    if (await terminal.question(`Type ${code} to apply, anything else to reject: `) !== code) {
      console.log("Rejected");
      return;
    }
    apply();
    console.log("Applied");
  } finally {
    terminal.close();
  }
}
