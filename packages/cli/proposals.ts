import { randomBytes, timingSafeEqual } from "node:crypto";
import { notebookReader } from "../mcp/notebook";
import { preview } from "../mcp/proposals";
import { MapError } from "./vault";

type Report = ReturnType<typeof preview>["result"]["before"];
const lifetime = 10 * 60 * 1000;

function verdicts(before: Report, after: Report) {
  const state = (r: Report) => new Map(r.claims.map(c => [c.id, c.state]));
  const old = state(before), next = state(after);
  return [...new Set([...old.keys(), ...next.keys()])].sort()
    .filter(id => old.get(id) !== next.get(id))
    .map(id => ({ id, before: old.get(id) ?? null, after: next.get(id) ?? null }));
}

function equal(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function reason(error: unknown) {
  if (error instanceof Error && !("syscall" in error) && !(error.cause && typeof error.cause === "object"))
    return error.message.slice(0, 500);
  return "Could not read notes safely.";
}

// Review tokens from `itholds-mcp --propose` in the browser with the same
// checks as the terminal reviewer. Only one review is open at a time, its ID
// is single use, and acceptance regenerates the proposal from disk.
export function proposals(folder: string, revision: () => string) {
  const read = notebookReader(folder);
  let open: { id: string; token: string; revision: string; expires: number } | undefined;

  function regenerate(token: string) {
    let operation: unknown;
    try { ({ operation } = JSON.parse(Buffer.from(token, "base64url").toString("utf8"))); }
    catch { throw new MapError(400, "Invalid proposal token."); }
    let proposal;
    try { proposal = preview(read(true), operation); }
    catch (error) { throw new MapError(422, "Cannot use this proposal. " + reason(error)); }
    if (!equal(proposal.result.token, token))
      throw new MapError(409, "Stale or invalid proposal. Ask the agent for a fresh proposal.");
    return proposal;
  }

  function start(input: unknown) {
    const token = (input as { token?: unknown } | null)?.token;
    if (typeof token !== "string" || token.length > 1 << 20 || !/^[\w-]+$/.test(token))
      throw new MapError(400, "Invalid proposal token.");
    open = undefined;
    const current = revision();
    const { result } = regenerate(token);
    const id = randomBytes(32).toString("hex");
    open = { id, token, revision: current, expires: Date.now() + lifetime };
    const { token: _, ...shown } = result;
    return { ...shown, review: id, revision: current, verdicts: verdicts(result.before, result.after) };
  }

  function decide(input: unknown) {
    const { review, decision, revision: seen } = (input ?? {}) as Record<string, unknown>;
    const current = open;
    if (!current || typeof review !== "string" || !equal(review, current.id))
      throw new MapError(409, "No open review. Preview the proposal again.");
    open = undefined;
    if (decision === "reject") return { decision: "rejected" };
    if (decision !== "accept") throw new MapError(400, "Choose accept or reject.");
    if (Date.now() > current.expires) throw new MapError(409, "Review expired. Preview the proposal again.");
    if (seen !== current.revision || revision() !== current.revision)
      throw new MapError(409, "Folder changed during review. Preview the proposal again.");
    const { result, apply } = regenerate(current.token);
    try { apply(); }
    catch (error) { throw new MapError(409, "Not applied. " + reason(error)); }
    return { decision: "accepted", file: result.file };
  }

  return { start, decide, close: () => { open = undefined; } };
}
