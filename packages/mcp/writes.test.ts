import { expect, test } from "bun:test";
import { appendLink, editNote, removeLink } from "./writes";
import { parseNote } from "itholds-engine";

const note = "---\r\ntitle: 'Rain'\r\nid: rain\r\nclaim: It rained.\r\nitholdsAccepted: true\r\n" +
  "tags: [field]\r\njointSupport: [[fog, dew]]\r\nlinks: []\r\n---\r\nBody  \r\n---\n";

test("edits preserve metadata, surrounding bytes and acceptance of unchanged statements", () => {
  const edited = editNote(note, { title: "Rain report", body: "New body\n" });
  expect(edited).toBe(note.replace("title: 'Rain'", 'itholdsReview: true\r\ntitle: "Rain report"')
    .replace("Body  \r\n---\n", "New body\n"));
  expect(editNote(edited, { claim: "Rain fell." })).toBe(edited.replace("It rained.", '"Rain fell."')
    .replace("itholdsAccepted: true", "itholdsAccepted: false"));
});

for (const list of ["links: [{type: supports, to: wet}, {type: contradicts, to: dry}]",
  "links:\r\n  - type: supports\r\n    to: wet\r\n  - type: contradicts\r\n    to: dry"]) {
  test("remove selected flow or block item, preserving other links and metadata", () => {
    const source = note.replace("links: []", list);
    const link = { type: "descriptive" as const, to: "wet", label: "field: 🌱\nreport", itholdsReview: true };
    const added = appendLink(source, link);
    expect(removeLink(added, 2)).toBe(source);
    for (const index of [0, 1]) {
      const removed = parseNote(removeLink(added, index));
      const expected = parseNote(added);
      expected.claim.links.splice(index, 1);
      expect(removed).toEqual(expected);
    }
  });
}
