import { expect, test } from "bun:test";
import { History } from "../app/history";

test("typing merges until a pause, a new group or a seal", () => {
  const h = new History<string>(100, 1000);
  h.record("", "a", "body:a:insert", 0);
  h.record("o", "a", "body:a:insert", 400);
  h.record("on", "a", "body:a:insert", 900);
  expect(h.past.map((e) => e.state)).toEqual([""]);
  h.record("one", "a", "body:a:insert", 2500);
  h.record("one ", "a", "body:a:delete", 2600);
  h.seal();
  h.record("one", "a", "body:a:delete", 2700);
  h.record("on", "a", undefined, 2750);
  h.record("o", "a", undefined, 2760);
  expect(h.past.map((e) => e.state)).toEqual([
    "",
    "one",
    "one ",
    "one",
    "on",
    "o",
  ]);
});

test("composition holds a step open across pauses", () => {
  const h = new History<string>(100, 1000);
  h.record("", "a", "body:a:insert", 0, true);
  h.record("k", "a", "body:a:insert", 5000, true);
  expect(h.past).toHaveLength(1);
});

test("undo and redo restore states and notes, new edits drop redo", () => {
  const h = new History<string>();
  h.record("v0", "a", "g", 0);
  h.record("v1", "b", undefined, 10);
  expect(h.undo("v2")).toEqual({ state: "v1", note: "b" });
  expect(h.undo("v1")).toEqual({ state: "v0", note: "a" });
  expect(h.undo("v0")).toBeUndefined();
  expect(h.redo("v0")).toEqual({ state: "v1", note: "a" });
  // Typing after an undo starts a new step even in the same group.
  h.record("v1", "a", "g", 20);
  expect(h.future).toEqual([]);
  expect(h.past.map((e) => e.state)).toEqual(["v0", "v1"]);
});

test("history is bounded and can be cleared", () => {
  const h = new History<number>(3);
  for (let i = 0; i < 10; i++) h.record(i, undefined, undefined, i);
  expect(h.past.map((e) => e.state)).toEqual([7, 8, 9]);
  h.clear();
  expect([h.past, h.future]).toEqual([[], []]);
  expect(h.undo(1)).toBeUndefined();
});
