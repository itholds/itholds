import { z } from "zod";

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/);
const text = z.string().regex(/\S/, "expected nonblank text");
const review = { itholdsReview: z.boolean().optional() };
const link = z.discriminatedUnion("type", [
  z.strictObject({ ...review, type: z.enum(["supports", "partly_supports", "contradicts"]), to: id }),
  z.strictObject({ ...review, type: z.literal("descriptive"), to: id, label: text }),
]);

export const ClaimSchema = z.strictObject({
  id, title: text, claim: text, links: z.array(link),
  ...review,
  itholdsAccepted: z.boolean().optional(),
  jointSupport: z.array(z.array(id).min(2).refine(
    group => new Set(group).size === group.length, "premises must be distinct",
  )).optional(),
}).superRefine(({ id, links }, ctx) => {
  links.forEach((link, index) => {
    if (link.type === "contradicts" && link.to === id)
      ctx.addIssue({ code: "custom", path: ["links", index, "to"],
        message: `Claim ${id} cannot contradict itself` });
  });
});

export const GraphSchema = z.array(ClaimSchema).superRefine((claims, ctx) => {
  const first = new Map<string, number>();
  for (const [i, claim] of claims.entries()) {
    const previous = first.get(claim.id);
    if (previous === undefined) first.set(claim.id, i);
    else ctx.addIssue({
      code: "custom", path: [i, "id"], message: `duplicate ID ${claim.id}`,
      params: { previous },
    });
  }
}).transform(claims => {
  const ids = new Set(claims.map(c => c.id));
  const resolve = (id: string): Reference =>
    ids.has(id) ? { status: "resolved", id } : { status: "missing", missingId: id };
  return claims.map(({ links, jointSupport, ...fields }) => ({
    ...fields,
    links: links.map(link => ({ ...link, to: resolve(link.to) })),
    ...(jointSupport && { jointSupport: jointSupport.map(group => group.map(resolve)) }),
  }));
}).brand<"Graph">();

export type Reference =
  | { status: "resolved"; id: string }
  | { status: "missing"; missingId: string };
export type Claim = z.infer<typeof ClaimSchema>;
export type Link = z.infer<typeof link>;
export type Graph = z.infer<typeof GraphSchema>;
export const graphJSONSchema = z.toJSONSchema(GraphSchema, { io: "input" });

export function toClaims(graph: Graph): Claim[] {
  const key = (ref: Reference) => ref.status === "resolved" ? ref.id : ref.missingId;
  return graph.map(({ links, jointSupport, ...fields }) => ({
    ...fields,
    links: links.map(link => ({ ...link, to: key(link.to) })),
    ...(jointSupport && { jointSupport: jointSupport.map(group => group.map(key)) }),
  }));
}

// Include descriptive links and every joint premise, even on claims that hold.
export function missingReferences(graph: Graph, fileFor: (id: string) => string, removed?: string) {
  const gaps: { file: string; claimId: string; missingId: string; path: string }[] = [];
  graph.forEach(({ id, links, jointSupport }) => {
    if (id === removed) return;
    function record(ref: Reference, path: string) {
      const missingId = ref.status === "missing" ? ref.missingId : ref.id === removed ? removed : undefined;
      if (missingId !== undefined)
        gaps.push({ file: fileFor(id), claimId: id, missingId, path });
    }
    links.forEach(({ to }, j) => record(to, `links.${j}.to`));
    jointSupport?.forEach((group, j) =>
      group.forEach((ref, k) => record(ref, `jointSupport.${j}.${k}`)));
  });
  return gaps;
}
