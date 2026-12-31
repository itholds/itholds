import { parseDocument, isMap, isScalar } from "yaml";
import { parseNote } from "itholds-engine/note";
import { markdown, type Note } from "../app/model";

export type DiskFile = { name: string; content: string };
export function decode({ name, content }: DiskFile): Note {
  return { file: name, ...parseNote(content, name) };
}
export function same(a: unknown, b: unknown) {
  return JSON.stringify(a) === JSON.stringify(b);
}

// Keep original bytes outside the edited YAML values. The parser verifies
// every result before PUT, including unknown fields and body line endings.
export function encode(next: Note, source?: DiskFile): DiskFile {
  const name = next.file;
  if (!source) return { name, content: markdown(next) };
  const old = decode(source);
  const eol = source.content.startsWith("---\r") ? "\r\n" : "\n";
  let header = source.content.slice(0, source.content.length - old.body.length);
  if (!same(old.claim, next.claim)) {
    const fence = header.match(/^---\r?\n([\s\S]*?)^---(?:\r?\n)?$/m)!;
    const yaml = fence[1];
    const doc = parseDocument(yaml);
    if (!isMap(doc.contents) || doc.contents.flow)
      throw Error("Unsupported mapping");
    const edits: { start: number; end: number; text: string }[] = [];
    let additions = "";
    for (const key of [
      "claim",
      "title",
      "links",
      "jointSupport",
      "itholdsAccepted",
    ] as const) {
      if (same(old.claim[key], next.claim[key])) continue;
      const pair = doc.contents.items.find(
        (p) => isScalar(p.key) && p.key.value === key,
      );
      const value = JSON.stringify(next.claim[key]);
      if (!value) throw Error("Missing value");
      if (!pair) {
        additions += key + ": " + value + eol;
        continue;
      }
      if (
        !isScalar(pair.key) ||
        !pair.key.range ||
        !pair.value ||
        typeof pair.value !== "object" ||
        !("range" in pair.value) ||
        !Array.isArray(pair.value.range)
      )
        throw Error("Missing range");
      const start = pair.key.range[1];
      const end = pair.value.range[1];
      const raw = yaml.slice(start, end);
      edits.push({
        start,
        end,
        text: ": " + value + (raw.endsWith("\n") ? eol : ""),
      });
    }
    let edited = yaml;
    for (const { start, end, text } of edits.sort((a, b) => b.start - a.start))
      edited = edited.slice(0, start) + text + edited.slice(end);
    header =
      "---" +
      eol +
      edited +
      additions +
      "---" +
      (header.endsWith("\n") ? eol : "");
  }
  const body =
    old.body === next.body ? old.body : next.body.replace(/\r?\n/g, eol);
  const content = header + (body && !header.endsWith("\n") ? eol : "") + body;
  const file = { name, content };
  const parsed = decode(file);
  if (
    !same(parsed.claim, next.claim) ||
    !same(parsed.extra, next.extra) ||
    parsed.body !== body ||
    new TextDecoder().decode(new TextEncoder().encode(content)) !== content
  )
    throw Error("Unsafe edit");
  return file;
}
