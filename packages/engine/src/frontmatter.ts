import { z } from "zod";
import { ClaimSchema } from "./graph";

const extraSchema = z.record(z.string(), z.json());
export type Extras = z.infer<typeof extraSchema>;
const fields = Object.keys(ClaimSchema.shape);

// One insertion, deletion, substitution or adjacent transposition.
function near(a: string, b: string): boolean {
  if (a.length > b.length) return near(b, a);
  if (b.length - a.length > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length !== b.length) return a.slice(i) === b.slice(i + 1);
  return a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}

export function checkExtras(extra: Extras) {
  for (const key of Object.keys(extra)) {
    const name = key.toLowerCase();
    const field = fields.find(f => name === f.toLowerCase() ||
      (f.length > 2 && near(name, f.toLowerCase())));
    if (field) throw Error(`unexpected field "${key}", did you mean "${field}"?`);
  }
  if (!extraSchema.safeParse(extra).success)
    throw Error("extra fields must have JSON-compatible values");
}

export function splitFields(raw: unknown) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw Error("expected a frontmatter mapping");
  const entries = Object.entries(raw);
  const extra: Extras = Object.fromEntries(entries.filter(([k]) => !fields.includes(k)));
  checkExtras(extra);
  const result = ClaimSchema.safeParse(Object.fromEntries(entries.filter(([k]) => fields.includes(k))));
  if (!result.success) throw Error(z.prettifyError(result.error));
  return { claim: result.data, extra };
}
