import { closeSync, constants, fchmodSync, fstatSync, fsyncSync, linkSync, lstatSync, openSync,
  readSync, realpathSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { isMap, isScalar, isSeq, parseDocument } from "yaml";
import { parseNote, type Link } from "itholds-engine";

function frontmatter(source: string) {
  const fence = /^(---\r?\n)([\s\S]*?\n)---(?:\r?\n|$)/.exec(source)!;
  const yaml = fence[2];
  return { doc: parseDocument(yaml), yaml, offset: fence[1].length, newline: fence[1].slice(3) };
}

export function editNote(source: string, fields: { title?: string; claim?: string; body?: string }) {
  const expected = parseNote(source);
  const { doc, offset, newline } = frontmatter(source);
  const replacements: [number, number, string][] = [];
  function set(key: string, value: string | boolean) {
    const node = doc.get(key, true);
    if (!node) {
      replacements.push([offset, offset, key + ": " + JSON.stringify(value) + newline]);
      return;
    }
    if (!isScalar(node) || !node.range) throw Error("Unsupported scalar");
    const [start, end] = node.range;
    replacements.push([offset + start, offset + end, JSON.stringify(value) +
      (source[offset + end - 1] === "\n" ? newline : "")]);
  }
  for (const key of ["title", "claim"] as const) {
    const value = fields[key];
    if (value === undefined || value === expected.claim[key]) continue;
    set(key, value);
    expected.claim[key] = value;
    if (key === "claim" && expected.claim.itholdsAccepted) {
      set("itholdsAccepted", false);
      expected.claim.itholdsAccepted = false;
    }
  }
  if (fields.body !== undefined && fields.body !== expected.body) {
    replacements.push([source.length - expected.body.length, source.length, fields.body]);
    expected.body = fields.body;
  }
  if (!replacements.length) throw Error("No changes");
  if (!expected.claim.itholdsReview) set("itholdsReview", true);
  expected.claim.itholdsReview = true;
  for (const [start, end, value] of replacements.sort((a, b) => b[0] - a[0]))
    source = source.slice(0, start) + value + source.slice(end);
  if (!isDeepStrictEqual(parseNote(source), expected)) throw Error("Cannot safely edit this YAML");
  return source;
}

export function removeLink(source: string, index: number) {
  const expected = parseNote(source);
  const { doc, yaml, offset, newline } = frontmatter(source);
  const seq = doc.get("links");
  if (!isSeq(seq) || !seq.range) throw Error("Unsupported sequence");
  let [start, end] = seq.range;
  let replacement = "[]" + (yaml[end - 1] === "\n" ? newline : "");
  if (seq.items.length > 1) {
    const ranges = seq.items.map(item => {
      if (!isMap(item) || !item.range) throw Error("Unsupported link");
      return item.range;
    });
    replacement = "";
    if (seq.flow) {
      start = index ? ranges[index - 1][1] : ranges[index][0];
      end = index ? ranges[index][1] : ranges[index + 1][0];
    } else {
      const rows = ranges.map(([pos]) => {
        const line = yaml.lastIndexOf("\n", pos - 1) + 1;
        if (!/^ *- +$/.test(yaml.slice(line, pos))) throw Error("Unsupported link indentation");
        return line;
      });
      start = rows[index];
      end = rows[index + 1] ?? end;
    }
  }
  const result = source.slice(0, offset + start) + replacement + source.slice(offset + end);
  expected.claim.links.splice(index, 1);
  if (!isDeepStrictEqual(parseNote(result), expected)) throw Error("Cannot safely remove this link");
  return result;
}

// Insert once, then prove the only semantic change is the appended link.
export function appendLink(source: string, link: Link) {
  const before = parseNote(source);
  const { doc, yaml, offset: header } = frontmatter(source);
  const seq = doc.get("links");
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
  offset += header;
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
