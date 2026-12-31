import { closeSync, constants, fchmodSync, fstatSync, fsyncSync, linkSync, lstatSync, openSync,
  readSync, realpathSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { isSeq, parseDocument } from "yaml";
import { parseNote, type Link } from "itholds-engine";

// Insert once, then prove the only semantic change is the appended link.
export function appendLink(source: string, link: Link) {
  const before = parseNote(source);
  const fence = /^(---\r?\n)([\s\S]*?\n)---(?:\r?\n|$)/.exec(source)!;
  const yaml = fence[2];
  const seq = parseDocument(yaml).get("links");
  const unsupported = Error("Cannot append safely. Use a plain block sequence or a flow array for links.");
  if (!isSeq(seq) || !seq.range) throw unsupported;
  const [start, end] = seq.range;
  const entry = JSON.stringify(link);
  let offset: number;
  let addition: string;
  if (seq.flow && yaml[end - 1] === "]") {
    offset = end - 1;
    const comma = seq.items.length && !yaml.slice(start, offset).trimEnd().endsWith(",");
    addition = (comma ? ", " : "") + entry;
  } else {
    const indent = yaml.slice(yaml.lastIndexOf("\n", start - 1) + 1, start);
    if (!/^ *$/.test(indent) || yaml[end - 1] !== "\n") throw unsupported;
    offset = end;
    addition = indent + "- " + entry + (yaml[end - 2] === "\r" ? "\r\n" : "\n");
  }
  offset += fence[1].length;
  const next = source.slice(0, offset) + addition + source.slice(offset);
  before.claim.links.push(link);
  if (!isDeepStrictEqual(parseNote(next), before)) throw unsupported;
  return next;
}

export function publish(path: string, source: string, mode: number | undefined, verify: () => void, verifyTarget: () => void) {
  const dir = dirname(path);
  const fd = openSync(dir, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  try {
    // Pin the destination directory across renames on Linux.
    const base = process.platform === "linux" ? "/proc/self/fd/" + fd : dir;
    const dest = join(base, basename(path));
    const temp = join(base, ".itholds-write.tmp");
    if (realpathSync.native(base) !== dir) throw Error("Notes directory changed");
    // Exclusive staging also serializes additions in this directory.
    const out = openSync(temp, "wx+", 0o600);
    const identity = fstatSync(out, { bigint: true });
    function ownsTemp() {
      const current = lstatSync(temp, { bigint: true, throwIfNoEntry: false });
      return current?.ino === identity.ino && current.dev === identity.dev;
    }
    let staged = true;
    try {
      const bytes = Buffer.from(source);
      writeFileSync(out, bytes);
      if (mode !== undefined) fchmodSync(out, mode & 0o777);
      fsyncSync(out);
      verify();
      const check = Buffer.alloc(bytes.length);
      if (fstatSync(out).size !== bytes.length || readSync(out, check, 0, check.length, 0) !== bytes.length ||
          !bytes.equals(check) || !ownsTemp() || realpathSync.native(base) !== dir)
        throw Error("Staged note changed");
      verifyTarget();
      if (!ownsTemp()) throw Error("Staged note replaced");
      if (mode === undefined) linkSync(temp, dest);
      else {
        renameSync(temp, dest);
        staged = false;
      }
    } finally {
      try {
        if (staged && ownsTemp()) unlinkSync(temp);
      } finally {
        closeSync(out);
      }
    }
  } finally {
    closeSync(fd);
  }
}
