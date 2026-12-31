import { createHash } from "node:crypto";
import { closeSync, constants, fchmodSync, fstatSync, fsyncSync, linkSync, lstatSync, mkdirSync,
  openSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { GraphSchema } from "itholds-engine";
import { parseNote, readNote } from "itholds-engine/note";

export class MapError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
function conflict(): never { throw new MapError(409, "Folder changed or busy. Review before saving."); }
function invalid(): never { throw new MapError(400, "Invalid map edit."); }

export const limit = 32 * 1024 * 1024;
const noteLimit = limit / 4;
const decode = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
type File = { name: string; content: string };

function safe(name: string) {
  return typeof name === "string" && name.endsWith(".md") && !name.startsWith(".") &&
    !/[<>:"/\\|?*\x00-\x1f]/.test(name) && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9]) *\./i.test(name) &&
    Buffer.byteLength(name) <= 255 && Buffer.from(name).toString() === name;
}

function identity(path: string) {
  const s = lstatSync(path, { bigint: true });
  if (!s.isDirectory()) conflict();
  return [s.dev, s.ino].join("/");
}

function read(path: string) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const s = fstatSync(fd, { bigint: true });
    if (!s.isFile() || s.nlink !== 1n || s.size > noteLimit) conflict();
    const content = decode.decode(readFileSync(fd));
    const after = lstatSync(path, { bigint: true });
    if (s.dev !== after.dev || s.ino !== after.ino || s.ctimeNs !== after.ctimeNs) conflict();
    return { content, stamp: [s.dev, s.ino, s.ctimeNs].join("/"), mode: Number(s.mode) & 0o777 };
  } finally { closeSync(fd); }
}

function stage(path: string, content: string, mode: number) {
  const fd = openSync(path, "wx", 0o600);
  try {
    writeFileSync(fd, content);
    fchmodSync(fd, mode);
    fsyncSync(fd);
  } finally { closeSync(fd); }
}

export function openVault(folder: string) {
  const root = resolve(folder);
  const id = identity(root);
  const canonical = realpathSync.native(root);
  const folderId = createHash("sha256").update(JSON.stringify([canonical, id])).digest("hex");
  const fd = openSync(canonical, constants.O_DIRECTORY | constants.O_RDONLY | constants.O_NOFOLLOW);
  const base = process.platform === "linux" ? "/proc/self/fd/" + fd : canonical;
  const lock = join(base, ".itholds-canvas");
  function verify() {
    if (identity(root) !== id || realpathSync.native(root) !== canonical ||
        realpathSync.native(base) !== canonical || identity(canonical) !== id) conflict();
  }

  function snapshot() {
    verify();
    const entries = new Map<string, ReturnType<typeof read>>();
    const files: File[] = [];
    const claims = [];
    const hash = createHash("sha256").update(folderId);
    let total = 0;
    for (const name of readdirSync(base).sort()) {
      if (name.startsWith(".") || !name.endsWith(".md")) continue;
      const path = join(base, name);
      if (!safe(name) || !lstatSync(path).isFile()) conflict();
      const entry = read(path);
      total += Buffer.byteLength(entry.content);
      if (total > limit) conflict();
      entries.set(name, entry);
      hash.update(JSON.stringify([name, entry.stamp, entry.content]));
      const note = readNote(entry.content, name, true);
      if (note) {
        claims.push(note.claim);
        files.push({ name, content: entry.content });
      }
    }
    GraphSchema.parse(claims);
    verify();
    return { snapshot: { revision: hash.digest("hex"), folderId, files }, entries, total };
  }

  function scan() {
    try { return snapshot(); } catch { return conflict(); }
  }

  function get() {
    if (lstatSync(lock, { throwIfNoEntry: false })) conflict();
    const result = scan().snapshot;
    if (lstatSync(lock, { throwIfNoEntry: false })) conflict();
    return result;
  }

  function put(input: unknown) {
    const { revision, files } = (input ?? {}) as { revision: string; files: File[] };
    if (typeof revision !== "string" || !Array.isArray(files) || !files.length) invalid();
    verify();
    try { mkdirSync(lock, { mode: 0o700 }); } catch { conflict(); }
    const lockId = identity(lock);
    const lockFd = openSync(lock, constants.O_DIRECTORY | constants.O_RDONLY | constants.O_NOFOLLOW);
    const work = process.platform === "linux" ? "/proc/self/fd/" + lockFd : lock;
    const pinned = fstatSync(lockFd, { bigint: true });
    function check() {
      verify();
      if (identity(lock) !== lockId || [pinned.dev, pinned.ino].join("/") !== lockId) conflict();
    }
    const cleanup: string[] = [];
    let publishing = false;
    try {
      check();
      const state = scan();
      if (state.snapshot.revision !== revision) conflict();
      const notes = new Map(state.snapshot.files.map(f => [f.name, parseNote(f.content)]));
      const names = new Set<string>();
      let total = state.total;
      for (const file of files) {
        if (!file || !safe(file.name) || typeof file.content !== "string") invalid();
        const { name, content } = file;
        const key = name.normalize().toLowerCase();
        if (names.has(key) || Buffer.byteLength(content) > noteLimit || Buffer.from(content).toString() !== content) invalid();
        names.add(key);
        const previous = notes.get(name);
        if (!previous && lstatSync(join(base, name), { throwIfNoEntry: false })) conflict();
        let next;
        try { next = parseNote(content); } catch { return invalid(); }
        if (previous && (previous.claim.id !== next.claim.id || !isDeepStrictEqual(previous.extra, next.extra))) invalid();
        notes.set(name, next);
        total += Buffer.byteLength(content) - Buffer.byteLength(state.entries.get(name)?.content ?? "");
      }
      if (total > limit || !GraphSchema.safeParse([...notes.values()].map(n => n.claim)).success) invalid();

      // Keep complete originals until the entire batch has been verified. A crash
      // or mid-publication error leaves the directory locked for manual recovery.
      const changes = files.filter(f => f.content !== state.entries.get(f.name)?.content);
      if (!changes.length) return state.snapshot;
      const changed = new Set(changes.map(f => f.name));
      function save(name: string, content: string, mode = 0o600) {
        check();
        const path = join(work, name);
        stage(path, content, mode);
        cleanup.push(path);
        return path;
      }
      save("manifest.json", JSON.stringify(changes.map(f => ({
        name: f.name, created: !state.entries.has(f.name),
      }))));
      const staged = changes.map(({ name, content }, i) => {
        const old = state.entries.get(name);
        if (old) {
          if (!(old.mode & 0o222)) throw new MapError(403, "Read-only note.");
          save(i + ".before", old.content);
        }
        const temp = save(i + ".after", content, old?.mode);
        return { temp, old, content, path: join(base, name) };
      });
      if (process.platform !== "win32") {
        fsyncSync(lockFd);
        fsyncSync(fd);
      }
      if (scan().snapshot.revision !== revision) conflict();
      for (const { temp, path, content, old } of staged) {
        check();
        if (read(temp).content !== content) conflict();
        if (old && !isDeepStrictEqual(read(path), old)) conflict();
        if (old) renameSync(temp, path);
        else linkSync(temp, path);
        publishing = true;
        if (!old) unlinkSync(temp);
      }
      if (process.platform !== "win32") fsyncSync(fd);
      const fresh = scan();
      if (fresh.entries.size !== state.entries.size + staged.filter(s => !s.old).length) conflict();
      for (const [name, original] of state.entries)
        if (!changed.has(name) && !isDeepStrictEqual(fresh.entries.get(name), original)) conflict();
      for (const { name, content } of files)
        if (fresh.entries.get(name)?.content !== content) conflict();
      publishing = false;
      return fresh.snapshot;
    } finally {
      try {
        if (!publishing) {
          check();
          for (const path of cleanup) if (lstatSync(path, { throwIfNoEntry: false })) unlinkSync(path);
          rmdirSync(lock);
        }
      } finally { closeSync(lockFd); }
    }
  }

  return { get, put, close: () => closeSync(fd), canonical };
}
