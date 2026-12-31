import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { dirname, join } from "node:path";
import { stringify } from "yaml";
import { atFile, parseNote, readNote, validate } from "./note";
export { parseNote } from "./note";
import { checkExtras, type Extras } from "./frontmatter";
import { ClaimSchema, toClaims, missingReferences, type Claim, type Graph } from "./graph";

export type Page = { file: string; body: string; extra?: Extras };
export type Gap = ReturnType<typeof missingReferences>[number];
export type Notebook = { graph: Graph; pages: Map<string, Page>; gaps: Gap[]; skipped: number };

export function formatNote(claim: Claim, body: string, file = "<note>", extra: Extras = {}): string {
  return atFile(file, () => {
    const data = ClaimSchema.parse(claim);
    checkExtras(extra);
    const yaml = stringify({ ...data, ...extra }, {
      lineWidth: 0, defaultStringType: "QUOTE_DOUBLE", defaultKeyType: "PLAIN",
      aliasDuplicateObjects: false,
    });
    const source = "---\n" + yaml + "---\n" + body;
    if (typeof body !== "string" || Buffer.from(source).toString() !== source)
      throw Error("expected valid Unicode text");
    if (Object.keys(extra).length && !isDeepStrictEqual(parseNote(source).extra, extra))
      throw Error("cannot preserve frontmatter values");
    return source;
  });
}

function* walk(root: string, dir = ""): Generator<string> {
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const file = join(dir, entry.name);
    if (entry.isSymbolicLink()) throw Error(`${file}: symlinks unsupported`);
    if (entry.isDirectory()) yield* walk(root, file);
    else if (entry.isFile() && file.endsWith(".md")) yield file;
  }
}

export function load(root: string, read = (file: string) => readFileSync(join(root, file))): Notebook {
  const files: string[] = [];
  const claims: Claim[] = [];
  let skipped = 0;
  const pages = new Map<string, Page>();
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  for (const file of [...walk(root)].sort()) {
    const source = atFile(file, () => decoder.decode(read(file)));
    const note = readNote(source, file, true);
    if (!note) {
      skipped++;
      continue;
    }
    const { claim, body, extra } = note;
    files.push(file);
    claims.push(claim);
    pages.set(claim.id, { file, body, extra });
  }
  const graph = validate(claims, files);
  const gaps = missingReferences(graph, id => pages.get(id)!.file);
  return { graph, pages, gaps, skipped };
}

// Export to a fresh directory so an edit can never overwrite unrelated files.
export function save(root: string, { graph, pages }: Pick<Notebook, "graph" | "pages">) {
  const files = graph.map(({ id }) => pages.get(id)?.file ?? id);
  const claims = toClaims(graph);
  validate(claims, files);
  const seen = new Set<string>();
  const output = claims.map(claim => {
    const page = pages.get(claim.id);
    if (!page) throw Error(`${claim.id}: missing page`);
    const { file, body } = page;
    if (!file.endsWith(".md") || /[\\:\0]/.test(file) ||
        file.split("/").some(part => !part || part.startsWith(".")))
      throw Error(`${file}: unsafe note path`);
    if (seen.has(file)) throw Error(`${file}: duplicate note path`);
    seen.add(file);
    return { file, source: formatNote(claim, body, file, page.extra) };
  });
  if (pages.size !== claims.length) throw Error("extra pages without claims");
  mkdirSync(root);
  for (const { file, source } of output) {
    const path = join(root, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, source, { flag: "wx" });
  }
}
