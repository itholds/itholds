import { useId, useRef, useState, type KeyboardEvent } from "react";
import type { Note } from "./model";

export type Command = {
  id: string;
  label: string;
  hint?: string;
  keys?: string;
  run: () => void;
};

const fold = (s: string) =>
  s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

// Rank notes by how well every search term matches. IDs count most, then the
// statement and title, then the body. Ties keep the note order.
export function search(notes: Note[], query: string, limit = 50) {
  const terms = fold(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return notes.slice(0, limit);
  const scored: [Note, number][] = [];
  for (const n of notes) {
    const id = fold(n.claim.id);
    const head = fold(n.claim.claim + " " + n.claim.title);
    const body = fold(n.body);
    let score = 0;
    for (const t of terms) {
      const s =
        id === t
          ? 60
          : id.startsWith(t)
            ? 40
            : head.startsWith(t) || head.includes(" " + t)
              ? 25
              : id.includes(t) || head.includes(t)
                ? 15
                : body.includes(t)
                  ? 5
                  : 0;
      if (!s) {
        score = 0;
        break;
      }
      score += s;
    }
    if (score) scored.push([n, score]);
  }
  return scored
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([n]) => n);
}

export function filter(commands: Command[], query: string) {
  const terms = fold(query).split(/\s+/).filter(Boolean);
  return commands.filter((c) => {
    const text = fold(c.label + " " + (c.hint ?? ""));
    return terms.every((t) => text.includes(t));
  });
}

export function Palette({
  notes,
  commands,
  create,
  go,
}: {
  notes: Note[];
  commands: Command[];
  create: (claim: string) => void;
  go: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const base = useId();
  const text = query.trim();
  const found = search(notes, text, text ? 20 : 8);
  const options: Command[] = [
    ...found.map((n) => ({
      id: "note:" + n.claim.id,
      label: n.claim.claim,
      hint: n.claim.id,
      run: () => go(n.claim.id),
    })),
    ...filter(commands, text),
    ...(text
      ? [
          {
            id: "create",
            label: "Create claim “" + text + "”",
            hint: "New note",
            run: () => create(text),
          },
        ]
      : []),
  ];
  const current = Math.min(index, options.length - 1);
  const option = (i: number) => base + "-" + i;
  function move(next: number) {
    const i = (next + options.length) % options.length;
    setIndex(i);
    list.current
      ?.querySelector("#" + CSS.escape(option(i)))
      ?.scrollIntoView({ block: "nearest" });
  }
  function key(e: KeyboardEvent<HTMLInputElement>) {
    // Leave keys to the input method while it is composing.
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    const steps: Record<string, number> = {
      ArrowDown: current + 1,
      ArrowUp: current - 1,
      Home: 0,
      End: options.length - 1,
    };
    if (Object.hasOwn(steps, e.key) && options.length) {
      if ((e.key === "Home" || e.key === "End") && !e.ctrlKey) return;
      e.preventDefault();
      move(steps[e.key]);
    } else if (e.key === "Enter" && options[current]) {
      e.preventDefault();
      options[current].run();
    }
  }
  const notesEnd = found.length;
  return (
    <div className="palette">
      <input
        // showModal() runs after mount and focuses this autofocus element.
        ref={(el) => el?.setAttribute("autofocus", "")}
        role="combobox"
        aria-label="Search notes and commands"
        aria-expanded="true"
        aria-controls={base + "-list"}
        aria-autocomplete="list"
        aria-activedescendant={options.length ? option(current) : undefined}
        placeholder="Search notes or type a command…"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setIndex(0);
        }}
        onKeyDown={key}
      />
      <ul id={base + "-list"} role="listbox" aria-label="Results" ref={list}>
        {options.map((o, i) => (
          <li
            key={o.id}
            id={option(i)}
            role="option"
            aria-selected={i === current}
            data-kind={i < notesEnd ? "note" : "command"}
            onPointerMove={() => i !== current && setIndex(i)}
            onClick={() => o.run()}
          >
            <span>{o.label}</span>
            {o.hint && <small>{o.hint}</small>}
            {o.keys && <kbd>{o.keys}</kbd>}
          </li>
        ))}
      </ul>
      {!options.length && <p className="subtitle">No matches.</p>}
      <p className="palette-help">
        <kbd>↑</kbd> <kbd>↓</kbd> to move, <kbd>Enter</kbd> to run,{" "}
        <kbd>Esc</kbd> to close
      </p>
    </div>
  );
}
