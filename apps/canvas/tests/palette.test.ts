import { expect, test } from "bun:test";
import { filter, search } from "../app/palette";
import { note } from "../app/model";

const notes = [
  note("sign", "The boarding sign points west.", "Check the notice."),
  note("notice", "The noon ferry leaves from West Pier.", "Café hours change."),
  note("fare", "A single crossing costs two shells."),
  note("signal", "Flags show the tide."),
];
const ids = (query: string) => search(notes, query).map((n) => n.claim.id);

test("search ranks IDs, then statements, then bodies", () => {
  expect(ids("")).toEqual(["sign", "notice", "fare", "signal"]);
  expect(ids("sign")).toEqual(["sign", "signal"]);
  expect(ids("west")).toEqual(["sign", "notice"]);
  expect(ids("notice")).toEqual(["notice", "sign"]);
  expect(ids("shells")).toEqual(["fare"]);
});

test("every term must match, ignoring case and accents", () => {
  expect(ids("FERRY pier")).toEqual(["notice"]);
  expect(ids("cafe")).toEqual(["notice"]);
  expect(ids("ferry shells")).toEqual([]);
  expect(search(notes, "", 2)).toHaveLength(2);
});

test("commands match their label and hint", () => {
  const run = () => {};
  const commands = [
    { id: "a", label: "Add atom", hint: "New statement", run },
    { id: "b", label: "Arrange notes", hint: "Layout", run },
    { id: "c", label: "Use dark theme", hint: "Theme", run },
  ];
  expect(filter(commands, "").map((c) => c.id)).toEqual(["a", "b", "c"]);
  expect(filter(commands, "layout").map((c) => c.id)).toEqual(["b"]);
  expect(filter(commands, "new st").map((c) => c.id)).toEqual(["a"]);
  expect(filter(commands, "THEME dark").map((c) => c.id)).toEqual(["c"]);
});
