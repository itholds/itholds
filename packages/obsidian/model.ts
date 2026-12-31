import { missingReferences, type Claim } from "itholds-engine/graph";
import { readNote, validate } from "itholds-engine/note";
import { reviewItems } from "itholds-engine/report";
import { check, removeClaim } from "itholds-engine/rules";

export function snapshot(notes: Map<string, Claim>) {
  const graph = validate([...notes.values()], [...notes.keys()]);
  const { claims } = check(graph);
  const pages = new Map([...notes].map(([path, claim]) => [claim.id, { path, ...claim }]));
  const fileFor = (id: string) => pages.get(id)!.path;
  const unreviewed = reviewItems(graph, fileFor);
  const references = missingReferences(graph, fileFor);
  const summary = Object.keys(claims).filter(id => claims[id].state !== "Holds").sort();

  function current(path: string) {
    const note = notes.get(path);
    if (!note) return;
    const { id, claim } = note;
    const missing = [...new Set(references.filter(r => r.claimId === id).map(r => r.missingId))];
    const review = unreviewed.filter(item => item.id === id);
    return { id, claim, review, finding: claims[id], missing,
      previewReferences: () => missingReferences(graph, fileFor, id),
      preview: () => removeClaim(graph, id).changes };
  }

  return { pages, claims, references, unreviewed, summary, current };
}

export type Report = ReturnType<typeof snapshot>;

// Cache parsed fields only. A changed file or folder invalidates pending reads too.
export class NoteIndex {
  private cache = new Map<string, Claim | undefined>();
  private revision = 0;

  invalidate(path?: string) {
    this.revision++;
    if (path) this.cache.delete(path);
    else this.cache.clear();
  }

  async scan(paths: string[], read: (path: string) => Promise<string>) {
    const revision = ++this.revision;
    const notes = new Map<string, Claim>();
    for (const path of paths.sort()) {
      if (!path.endsWith(".md") || /(^|\/)\./.test(path)) continue;
      if (!this.cache.has(path)) {
        const source = await read(path).catch(error => {
          throw Error(`${path}: ${error instanceof Error ? error.message : error}`);
        });
        if (revision !== this.revision) return;
        this.cache.set(path, readNote(source, path, true)?.claim);
      }
      const note = this.cache.get(path);
      if (note) notes.set(path, note);
    }
    return snapshot(notes);
  }
}
