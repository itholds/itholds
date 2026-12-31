import {
  ClaimSchema,
  GraphSchema,
  type Claim,
  type Link,
} from "itholds-engine/graph";
import {
  check,
  dependencies,
  removeClaim,
  type Finding,
} from "itholds-engine/rules";
import { parseNote } from "itholds-engine/note";
import { z } from "zod";
import { stringify } from "yaml";
import { zipSync, strToU8 } from "fflate";

export type { Finding, Link };
export type Point = { x: number; y: number };
export type Note = ReturnType<typeof parseNote> & { file: string };
export type Board = {
  name: string;
  notes: Note[];
  positions: Record<string, Point>;
  sketch?: boolean;
};
export function evaluate(notes: Note[]) {
  return check(GraphSchema.parse(notes.map((n) => n.claim)));
}
export type Role = "source" | "upstream" | "downstream" | "cycle";
export type Change = { id: string; from: string; to: string };
// Dependencies and withdrawal use the engine directly, so the canvas agrees
// with `itholds impact`. Nothing here changes the notes.
export function explore(notes: Note[], id: string, withdraw: boolean) {
  const graph = GraphSchema.parse(notes.map((n) => n.claim));
  const found = dependencies(graph, id);
  const roles: Record<string, Role> = { [id]: "source" };
  const down = new Set(found.downstream.map((d) => d.id));
  for (const d of found.upstream)
    roles[d.id] = down.has(d.id) ? "cycle" : "upstream";
  for (const d of found.downstream) roles[d.id] ??= "downstream";
  const wires: Record<string, "upstream" | "downstream"> = {};
  for (const e of found.edges.downstream)
    wires[e.from + ">" + e.to] = "downstream";
  for (const e of found.edges.upstream) wires[e.from + ">" + e.to] = "upstream";
  const changes: Change[] | undefined = withdraw
    ? removeClaim(graph, id).changes
    : undefined;
  return { ...found, roles, wires, changes };
}
export type Exploration = ReturnType<typeof explore>;
export function explain(f: Finding) {
  switch (f.reason) {
    case "accepted":
      return "You chose this statement as a starting point.";
    case "supported":
      return (
        "Supported by " +
        f.premises.join(" and ") +
        ". This follows under the current starting points."
      );
    case "contradicted":
      return "Contradicted by " + f.by.join(", ") + ", which currently holds.";
    case "conflict":
      return (
        "Both sides have support. Review the contradiction with " +
        f.by.join(", ") +
        "."
      );
    default:
      return (
        {
          unsupported: "No complete support yet.",
          partial: "Partial support alone is insufficient.",
          missing: "A required premise is missing.",
          relies_on_conflict: "Support depends on an unresolved conflict.",
        }[f.reason] +
        (f.blocked.length
          ? " Waiting on " +
            f.blocked.map((g) => g.join(" and ")).join(" or ") +
            "."
          : "") +
        (f.partial.length
          ? " Partial support from " + f.partial.join(", ") + "."
          : "")
      );
  }
}
export function note(
  id: string,
  claim: string,
  body = "",
  fields: Partial<Claim> = {},
): Note {
  return {
    claim: { id, title: claim, claim, links: [], ...fields },
    body,
    extra: {},
    file: id + ".md",
  };
}
export const sample: Board = {
  name: "Moon phases",
  sketch: true,
  notes: [
    note(
      "A01",
      "Sunlight reaches half the Moon.",
      "Assume a fixed direction of sunlight and no eclipse.",
      { itholdsAccepted: true },
    ),
    note(
      "A02",
      "The Moon moves around Earth.",
      "Observe the Moon on successive nights.",
      { itholdsAccepted: true },
    ),
    note(
      "A03",
      "We see a changing fraction of the lit half.",
      "Imagine watching a ball lit by a lamp. Walk around it and the bright part seems to grow and shrink. The lamp keeps lighting half the ball.",
      {
        jointSupport: [["A01", "A02"]],
        links: [
          { type: "contradicts", to: "A04" },
          { type: "partly_supports", to: "A05" },
        ],
      },
    ),
    note("A04", "We always see the same fraction lit."),
    note(
      "A05",
      "A full cycle takes about 29.5 days.",
      "We still need a measurement of the period.",
    ),
  ],
  positions: {
    A01: { x: 112, y: 84 },
    A02: { x: 112, y: 322 },
    A03: { x: 568, y: 232 },
    A04: { x: 249, y: 554 },
    A05: { x: 683, y: 554 },
  },
};

export function position(i: number): Point {
  return { x: 110 + (i % 3) * 390, y: 80 + Math.floor(i / 3) * 245 };
}
// Match the folder server, including the extension in the UTF-8 byte limit.
const filename = z
  .string()
  .endsWith(".md")
  .refine((name) => !name.startsWith("."))
  .refine((name) => !/[<>:"/\\|?*\x00-\x1f]/.test(name))
  .refine((name) => !/^(con|prn|aux|nul|com[1-9]|lpt[1-9]) *\./i.test(name))
  .refine((name) => {
    const bytes = new TextEncoder().encode(name);
    return (
      bytes.length <= 255 &&
      new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes) === name
    );
  });
const saved = z.object({
  name: z.string(),
  sketch: z.boolean().optional(),
  notes: z.array(
    z.object({
      claim: z.unknown(),
      file: filename,
      body: z.string(),
      extra: z.record(z.string(), z.json()),
    }),
  ),
  positions: z.record(z.string(), z.object({ x: z.number(), y: z.number() })),
});
export function restore(raw: string): Board {
  const data = saved.parse(JSON.parse(raw));
  const notes = data.notes.map((n) => ({
    ...n,
    claim: ClaimSchema.parse(n.claim),
  }));
  evaluate(notes);
  if (notes.some((n) => !Object.hasOwn(data.positions, n.claim.id)))
    throw Error("Missing layout");
  return { ...data, notes };
}
export async function readFiles(files: File[]): Promise<Board> {
  if (
    !files.length ||
    files.length > 200 ||
    files.reduce((sum, f) => sum + f.size, 0) > 1500000
  )
    throw Error("Select 1–200 Markdown files up to 1.5 MB total.");
  const names = new Set<string>();
  const notes = await Promise.all(
    files.map(async (f) => {
      const key = f.name.normalize().toLowerCase();
      if (!filename.safeParse(f.name).success || names.has(key))
        throw Error("Choose distinct, portable .md filenames.");
      names.add(key);
      const source = new TextDecoder("utf-8", {
        fatal: true,
        ignoreBOM: true,
      }).decode(await f.arrayBuffer());
      return { ...parseNote(source, f.name), file: f.name };
    }),
  );
  if (!GraphSchema.safeParse(notes.map((n) => n.claim)).success)
    throw Error("Check for duplicate claim IDs.");
  return {
    name: "Imported map",
    notes,
    positions: Object.fromEntries(
      notes.map((n, i) => [n.claim.id, position(i)]),
    ),
  };
}
export function markdown(n: Note) {
  const source =
    "---\n" +
    stringify(
      { ...n.claim, ...n.extra },
      {
        lineWidth: 0,
        defaultStringType: "QUOTE_DOUBLE",
        aliasDuplicateObjects: false,
      },
    ) +
    "---\n" +
    n.body;
  const parsed = parseNote(
    new TextDecoder("utf-8", { fatal: true }).decode(strToU8(source)),
  );
  if (
    JSON.stringify(parsed) !==
    JSON.stringify({
      claim: ClaimSchema.parse(n.claim),
      extra: n.extra,
      body: n.body,
    })
  )
    throw Error("Cannot preserve " + n.file);
  return source;
}
export function archive(notes: Note[]) {
  return zipSync(
    Object.fromEntries(
      notes.map((n) => [filename.parse(n.file), strToU8(markdown(n))]),
    ),
  );
}
export type Edge = {
  from: string;
  to: string;
  type: Link["type"] | "joint";
  label: string;
  index: number;
  joint: boolean;
  review?: boolean;
};
export function edges(notes: Note[]): Edge[] {
  return notes.flatMap(({ claim: c }) => [
    ...c.links.map((l, index) => ({
      from: c.id,
      to: l.to,
      type: l.type,
      label: l.type === "descriptive" ? l.label : l.type.replace("_", " "),
      index,
      joint: false,
      review: l.itholdsReview,
    })),
    ...(c.jointSupport ?? []).flatMap((group, index) =>
      group.map((from) => ({
        from,
        to: c.id,
        type: "joint" as const,
        label: "joint support",
        index,
        joint: true,
      })),
    ),
  ]);
}
