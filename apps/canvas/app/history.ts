// Bounded undo history. Each entry holds the state before a step and the note
// it changed so undo can show that note again.
//
// Steps that share a group merge while the person keeps typing. A pause, a
// different group or an explicit seal (focus, paste, note change, undo or
// redo) starts a new step.
export type Entry<T> = { state: T; note?: string };

export class History<T> {
  past: Entry<T>[] = [];
  future: Entry<T>[] = [];
  private group?: string;
  private last = -Infinity;
  constructor(
    readonly limit = 100,
    readonly pause = 1000,
  ) {}
  record(
    before: T,
    note?: string,
    group?: string,
    now = Date.now(),
    hold = false,
  ) {
    const merge =
      group !== undefined &&
      group === this.group &&
      this.past.length > 0 &&
      (hold || now - this.last < this.pause);
    this.group = group;
    this.last = now;
    this.future = [];
    if (merge) return;
    this.past.push({ state: before, note });
    if (this.past.length > this.limit) this.past.shift();
  }
  seal() {
    this.group = undefined;
  }
  clear() {
    this.past = [];
    this.future = [];
    this.seal();
  }
  private move(from: Entry<T>[], to: Entry<T>[], current: T) {
    const entry = from.pop();
    if (!entry) return;
    to.push({ state: current, note: entry.note });
    if (to.length > this.limit) to.shift();
    this.seal();
    return entry;
  }
  undo(current: T) {
    return this.move(this.past, this.future, current);
  }
  redo(current: T) {
    return this.move(this.future, this.past, current);
  }
}
