import { z } from "zod";
import { position, restore, evaluate, type Board } from "../app/model";
import { decode, encode, same, type DiskFile } from "./markdown";

type Snapshot = { revision: string; folderId: string; files: DiskFile[] };
const layout = z.record(z.string(), z.object({ x: z.number(), y: z.number() }));
const conflict =
  "Folder changed. Saving paused. Export your draft before loading disk.";
async function request(
  token: string,
  changes?: { revision: string; files: DiskFile[] },
): Promise<Snapshot> {
  const result = await fetch("/api/map", {
    method: changes ? "PUT" : "GET",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    body: changes && JSON.stringify(changes),
    cache: "no-store",
    redirect: "error",
    credentials: "omit",
    signal: AbortSignal.timeout(12000),
  });
  if (!result.ok) throw result.status;
  return result.json();
}

type Report = {
  summary: Record<string, number>;
  claims: { id: string; file: string; state: string }[];
};
export type Proposal = {
  review: string;
  revision: string;
  author: string;
  file: string;
  diff: string;
  before: Report;
  after: Report;
  verdicts: { id: string; before: string | null; after: string | null }[];
};
async function post<T>(token: string, path: string, data: unknown): Promise<T> {
  let result: Response;
  try {
    result = await fetch(path, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(data),
      cache: "no-store",
      redirect: "error",
      credentials: "omit",
      signal: AbortSignal.timeout(12000),
    });
  } catch {
    throw Error("Cannot reach the CLI. Check it is still running.");
  }
  const body = await result.json().catch(() => ({}));
  if (!result.ok)
    throw Error(typeof body.error === "string" ? body.error : "Request failed.");
  return body;
}

export class Folder {
  private draftKey: string;
  private layoutKey: string;
  private timer?: number;
  private busy = false;
  private generation = 0;
  private dirty = false;
  private stopped = false;
  private unprotected = false;
  private layoutWarning = false;
  private listener: (board?: Board) => void = () => {};
  board: Board;
  status = "Saved to folder";
  canRetry = true;
  paused = false;
  private constructor(
    private token: string,
    private disk: Snapshot,
  ) {
    this.layoutKey = "itholds.layout." + disk.folderId;
    this.draftKey = "itholds.draft." + disk.folderId;
    this.board = this.fromDisk(disk);
    const draft = sessionStorage.getItem(this.draftKey);
    if (draft) {
      const recovery = JSON.parse(draft);
      this.board = restore(JSON.stringify(recovery.board));
      this.canRetry = recovery.revision === disk.revision;
      this.dirty = true;
      this.paused = true;
      this.status = this.canRetry
        ? "Recovered unsaved work. Retry to save or export a copy."
        : "Recovered unsaved work. Disk changed. Export your draft before loading disk.";
    }
  }
  // Accepting requires a clean board so a proposal never overwrites a draft.
  get clean() {
    return !this.dirty && !this.paused && !this.busy;
  }
  async propose(token: string) {
    if (this.clean) await this.sync();
    return post<Proposal>(this.token, "/api/proposals", { token: token.trim() });
  }
  async decide(proposal: Proposal, accept: boolean) {
    if (accept && !this.clean)
      throw Error("Save or export your unsaved edits before accepting.");
    if (accept && proposal.revision !== this.disk.revision)
      throw Error("Folder changed during review. Preview the proposal again.");
    const result = await post<{ decision: string }>(
      this.token,
      "/api/proposals/decision",
      {
        review: proposal.review,
        decision: accept ? "accept" : "reject",
        revision: this.disk.revision,
      },
    );
    if (accept) {
      await this.sync();
      this.status = "Accepted proposal for " + proposal.file + ".";
    } else this.status = "Rejected proposal. Nothing changed.";
    this.listener();
    return result;
  }
  static async open(token: string) {
    return new Folder(token, await request(token));
  }
  private fromDisk(snapshot: Snapshot): Board {
    const notes = snapshot.files.map(decode);
    evaluate(notes);
    let positions: Board["positions"] = {};
    try {
      positions = layout.parse(
        JSON.parse(localStorage.getItem(this.layoutKey) ?? "{}"),
      );
    } catch {
      this.layoutWarning = true;
    }
    return {
      name: "Local folder",
      notes,
      positions: Object.fromEntries(
        notes.map(({ claim: { id } }, i) => [
          id,
          Object.hasOwn(positions, id) ? positions[id] : position(i),
        ]),
      ),
    };
  }
  get message() {
    return (
      this.status +
      (this.unprotected
        ? " Draft in memory only. Export before leaving."
        : "") +
      (this.layoutWarning ? " Layout unavailable." : "")
    );
  }
  private protect() {
    try {
      if (this.dirty)
        sessionStorage.setItem(
          this.draftKey,
          JSON.stringify({ revision: this.disk.revision, board: this.board }),
        );
      else sessionStorage.removeItem(this.draftKey);
      this.unprotected = false;
    } catch {
      this.unprotected = true;
    }
  }
  watch(listener: (board?: Board) => void) {
    this.listener = listener;
    const poll = window.setInterval(() => {
      if (!this.dirty && !this.paused) void this.sync();
    }, 2000);
    const guard = (event: BeforeUnloadEvent) => {
      if (this.dirty && this.unprotected) {
        event.preventDefault();
        event.returnValue = true;
      }
    };
    window.addEventListener("beforeunload", guard);
    return () => {
      this.stopped = true;
      window.clearInterval(poll);
      window.clearTimeout(this.timer);
      window.removeEventListener("beforeunload", guard);
    };
  }
  edit(next: Board) {
    if (next.positions !== this.board.positions) {
      try {
        localStorage.setItem(this.layoutKey, JSON.stringify(next.positions));
      } catch {
        this.layoutWarning = true;
      }
    }
    const changed = next.notes !== this.board.notes;
    this.board = next;
    if (!changed) return;
    this.generation++;
    this.dirty = true;
    this.protect();
    if (!this.paused) {
      this.status = "Unsaved changes";
      this.queue();
    }
  }
  private queue() {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.sync(), 650);
  }
  private changes(board: Board) {
    const entries = new Map(this.disk.files.map((f) => [f.name, f]));
    const files: DiskFile[] = [];
    for (const note of board.notes) {
      const source = entries.get(note.file);
      const original = source && decode(source);
      if (
        !original ||
        !same(original.claim, note.claim) ||
        original.body.replaceAll("\r\n", "\n") !==
          note.body.replaceAll("\r\n", "\n")
      )
        files.push(encode(note, source));
      entries.delete(note.file);
    }
    if (entries.size) throw Error("Deletion blocked");
    return files;
  }
  // Only one request runs at a time. A response to an older edit can
  // advance the revision but must never replace a newer draft.
  async sync(discard = false) {
    if (this.busy || this.stopped || (!discard && !this.canRetry)) return;
    this.busy = true;
    const generation = this.generation;
    const saving = this.dirty && !discard;
    try {
      if (saving) {
        this.status = "Saving…";
        this.listener();
      }
      const files = saving ? this.changes(this.board) : [];
      const fresh = await request(
        this.token,
        files.length ? { revision: this.disk.revision, files } : undefined,
      );
      if (this.stopped) return;
      if (fresh.folderId !== this.disk.folderId) throw Error();
      const changed = fresh.revision !== this.disk.revision;
      if (!files.length && changed && this.dirty && !discard) throw 409;
      if (generation !== this.generation) {
        if (files.length) this.disk = fresh;
        if (discard || this.paused) throw 409;
        return;
      }
      const replace = discard || (!saving && changed);
      if (replace) this.board = this.fromDisk(fresh);
      this.disk = fresh;
      this.dirty = false;
      this.paused = false;
      this.canRetry = true;
      this.protect();
      this.status = replace ? "Loaded from folder" : "Saved to folder";
      this.listener(replace ? this.board : undefined);
    } catch (error) {
      this.paused = true;
      if (error === 409) this.canRetry = false;
      this.status =
        error === 409
          ? conflict
          : this.dirty
            ? "Not saved. Check the folder or export your draft."
            : "Cannot refresh. Check the folder and CLI.";
      this.listener();
    } finally {
      this.busy = false;
      if (this.dirty && !this.paused) this.queue();
    }
  }
}
