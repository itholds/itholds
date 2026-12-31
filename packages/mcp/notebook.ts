import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { load, warnings } from "itholds-engine";
import { publish } from "./writes";

export function notebookReader(folder: string) {
  const root = resolve(folder);
  const initial = lstatSync(root, { bigint: true });
  if (!initial.isDirectory()) throw Error("Expected a directory, not a symlink");
  const canonical = realpathSync.native(root);

  function verifyRoot() {
    const current = lstatSync(root, { bigint: true });
    if (current.dev !== initial.dev || current.ino !== initial.ino ||
        realpathSync.native(root) !== canonical) throw Error("Notes directory changed");
  }

  // Discovery and reading happen separately. Check the opened file before
  // decoding any bytes, including when a parent directory has been replaced.
  function read(file: string) {
    const path = join(canonical, file);
    const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      verifyRoot();
      const stat = fstatSync(fd, { bigint: true });
      const actual = realpathSync.native(process.platform === "linux" ? "/proc/self/fd/" + fd : path);
      const current = lstatSync(path, { bigint: true });
      if (!stat.isFile() || actual !== path || realpathSync.native(path) !== path ||
          current.dev !== stat.dev || current.ino !== stat.ino)
        throw Error("Unsafe or changed note path");
      return { bytes: readFileSync(fd), stat };
    } finally {
      closeSync(fd);
    }
  }

  return (capture: boolean) => {
    verifyRoot();
    const snapshot = new Map<string, ReturnType<typeof read>>();
    const book = load(canonical, file => {
      const entry = read(file);
      if (capture) {
        if (entry.stat.nlink !== 1n) throw Error("Hard-linked notes unsupported");
        snapshot.set(file, entry);
      }
      return entry.bytes;
    });
    function fingerprint() {
      const hash = createHash("sha256");
      hash.update(JSON.stringify([canonical, String(initial.dev), String(initial.ino)]));
      for (const [file, { bytes, stat }] of snapshot) {
        hash.update(JSON.stringify([file, String(stat.dev), String(stat.ino), String(stat.ctimeNs), bytes.length]));
        hash.update(bytes);
      }
      return hash.digest("hex");
    }

    function available(file: string) {
      verifyRoot();
      if (lstatSync(join(canonical, file), { throwIfNoEntry: false }))
        throw Error("Destination already exists");
    }

    function commit(file: string, source: string, create: boolean) {
      const original = snapshot.get(file);
      if (create) available(file);
      else if (!original) throw Error("Missing original");
      function unchanged(name: string) {
        const previous = snapshot.get(name);
        const current = read(name);
        if (!previous || previous.stat.dev !== current.stat.dev || previous.stat.ino !== current.stat.ino ||
            previous.stat.ctimeNs !== current.stat.ctimeNs || !previous.bytes.equals(current.bytes))
          throw Error("Notes changed during write. Retry after reviewing the folder.");
        return current.bytes;
      }
      publish(join(canonical, file), source, original && Number(original.stat.mode), () => {
        verifyRoot();
        let count = 0;
        load(canonical, name => {
          count++;
          return unchanged(name);
        });
        if (count !== snapshot.size) throw Error("Notes changed during write");
      }, () => {
        verifyRoot();
        if (original) unchanged(file);
      });
    }
    const folderWarnings = () => warnings(book.gaps,
      book.graph.some(c => c.itholdsReview || c.links.some(l => l.itholdsReview)));
    return { ...book, snapshot, fingerprint, available, commit, folderWarnings };
  };
}

export type Book = ReturnType<ReturnType<typeof notebookReader>>;
