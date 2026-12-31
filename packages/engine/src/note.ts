import { isAlias, isMap, isNode, isPair, isScalar, parseDocument, visit } from "yaml";
import { splitFields } from "./frontmatter";
import { GraphSchema, type Graph } from "./graph";

export function atFile<T>(file: string, action: () => T): T {
  try {
    return action();
  } catch (error) {
    throw new Error(`${file}: ${error instanceof Error ? error.message : error}`, { cause: error });
  }
}

export function parseNote(source: string, file = "<note>") {
  return readNote(source, file, false)!;
}

export function readNote(source: string, file: string, skipOrdinary: boolean) {
  return atFile(file, () => {
    // Try the immediate closing fence before scanning any body lines.
    const match = /^---\r?\n(|[\s\S]*?\n)---(?:\r?\n|$)/.exec(source);
    if (!match && skipOrdinary && !/^\uFEFF?---[ \t]*\r?\n/.test(source)) return;
    if (!match) throw Error("expected --- frontmatter fences");
    const doc = parseDocument(match[1]);
    // Obsidian notes often have a title or ID of their own.
    if (skipOrdinary && !doc.errors.length && (!isMap(doc.contents) ||
        !["claim", "links", "jointSupport", "itholdsAccepted"].some(key => doc.has(key)))) return;
    const problem = doc.errors[0] ?? doc.warnings[0];
    if (problem) throw problem;
    if (doc.comment || doc.commentBefore || doc.directives.yaml.explicit)
      throw Error("unsupported YAML comments or directives");
    visit(doc, (_, node) => {
      if (isPair(node) && (!isScalar(node.key) || typeof node.key.value !== "string"))
        throw Error("expected string keys");
      if (isScalar(node) && typeof node.value === "number" &&
          Number.isInteger(node.value) && !Number.isSafeInteger(node.value))
        throw Error("unsafe integer in frontmatter");
      if (!isNode(node)) return;
      if (isAlias(node) || node.comment || node.commentBefore ||
          ("anchor" in node && node.anchor) || node.tag)
        throw Error("unsupported YAML alias, anchor, comment or tag");
    });
    return { ...splitFields(doc.toJS()), body: source.slice(match[0].length) };
  });
}

export function validate(claims: unknown, files: string[]): Graph {
  const result = GraphSchema.safeParse(claims);
  if (result.success) return result.data;
  throw Error(result.error.issues.map(issue => {
    const [index, ...path] = issue.path;
    const previous = issue.code === "custom" ? issue.params?.previous : undefined;
    const origin = previous === undefined ? "" : ` (first in ${files[previous]})`;
    return `${files[Number(index)] ?? "graph"}: ${path.join(".")}: ${issue.message}${origin}`;
  }).join("\n"));
}
