import {
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  type ReactNode,
} from "react";
import {
  FileText,
  Columns2,
  Workflow,
  Undo2,
  Redo2,
  MousePointer2,
  Hand,
  SquarePlus,
  MoveUpRight,
  List,
  Download,
  Upload,
  FilePlus2,
  Expand,
  Shrink,
  Eye,
  PencilLine,
  X,
  Trash2,
  Plus,
  Link2,
  Network,
  Search,
} from "lucide-react";
import { Brand } from "./brand";
import { ThemeButton } from "./theme";
import { Graph, Verdict } from "./graph";
import { Markdown } from "./markdown";
import { History } from "./history";
import { arrange } from "./layout";
import { ProposalReview } from "./review";
import { Palette, type Command } from "./palette";
import { Dependencies, TraceBar, summary, type Trace } from "./trace";
import {
  archive,
  readFiles,
  note,
  restore,
  position,
  evaluate,
  explore,
  explain,
  edges,
  sample,
  type Board,
  type Note,
  type Point,
  type Link,
  type Edge,
} from "./model";

import type { Folder } from "../folder/storage";
const key = "itholds.canvas.v1";
const hints = {
  supports: "Full support. A supporter that holds makes this hold.",
  partly_supports: "Partial support. It never makes a claim hold alone.",
  contradicts: "Counts both ways. A rival that holds stops the other.",
  descriptive: "Context only. Checks ignore this link.",
  joint: "Counts only when every note in the group holds.",
};
function describe(e: Edge, incoming: boolean): [string, string] {
  const name =
    e.type === "joint"
      ? incoming
        ? "Jointly supported by · group " + (e.index + 1)
        : "Part of joint support for"
      : e.type === "descriptive"
        ? incoming
          ? "Linked as “" + e.label + "” by"
          : "“" + e.label + "”"
        : {
            supports: incoming ? "Supported by" : "Supports",
            partly_supports: incoming
              ? "Partly supported by"
              : "Partly supports",
            contradicts: incoming ? "Contradicted by" : "Contradicts",
          }[e.type];
  return [name, hints[e.type]];
}
function Tool({
  name,
  action,
  children,
  pressed,
  disabled,
  keys,
  className,
}: {
  name: string;
  action: () => void;
  children: ReactNode;
  pressed?: boolean;
  disabled?: boolean;
  keys?: [label: string, aria: string];
  className?: string;
}) {
  return (
    <button
      className={className}
      title={keys ? name + " (" + keys[0] + ")" : name}
      aria-label={name}
      aria-keyshortcuts={keys?.[1]}
      aria-pressed={pressed}
      onClick={action}
      disabled={disabled}
    >
      {children}
    </button>
  );
}
function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current!.showModal();
  }, []);
  return (
    <dialog
      aria-label={title}
      ref={ref}
      onCancel={close}
      className={
        title === "Review proposal"
          ? "wide"
          : title === "Commands"
            ? "commands"
            : undefined
      }
    >
      <div className="row">
        <h2>{title}</h2>
        <Tool name="Close" action={close}>
          <X />
        </Tool>
      </div>
      {children}
    </dialog>
  );
}

export default function Page() {
  return <Canvas />;
}
// Mount after loading the board. Remount with a new key to replace it
// and discard the previous selection and undo history. The host owns
// persistence, including reporting pending writes and errors in controls.
export type BoardSession = {
  board: Board;
  edit(board: Board): void;
  label: string;
  controls: ReactNode;
};

type CanvasProps =
  | { folder?: Folder; session?: never }
  | { session: BoardSession; folder?: never };

export function Canvas({ folder, session }: CanvasProps) {
  const source = folder ?? session;
  const controls = useRef<HTMLDivElement>(null);
  const [, redraw] = useState(0);
  const [board, setBoard] = useState<Board>(source?.board ?? sample);
  const [ready, setReady] = useState(false);
  const [blank, setBlank] = useState(false);
  const [warning, warn] = useState("");
  const [active, select] = useState(source?.board.notes[0]?.claim.id ?? "A03");
  const [view, setView] = useState("Both");
  const [pan, setPan] = useState(false);
  const [modal, show] = useState("");
  const [kind, setKind] = useState<Link["type"]>("supports");
  const [pending, setPending] = useState<Board>();
  const [error, fail] = useState("");
  const [notice, announce] = useState("");
  const [home, goHome] = useState(0);
  const [mode, setMode] = useState<"Write" | "Preview">("Write");
  // A dependency trace is a read-only overlay. It never enters the board,
  // undo history or the folder.
  const [trace, setTrace] = useState<Trace>();
  // Focus returns here when the command palette closes without moving it.
  const back = useRef<Element | null>(null);
  const page = useRef<HTMLElement>(null);
  const scrolls = useRef<Record<string, number>>({});
  const focusPage = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const saved = useRef<string | null>(null);
  const history = useRef(new History<Board>()).current;
  // The latest input event decides how the next text change is grouped.
  const typing = useRef({ kind: "insert", alone: false, composing: false });
  const current =
    board.notes.find((n) => n.claim.id === active) ?? board.notes[0];
  const c = current?.claim;
  const { claims } = evaluate(board.notes);
  const links = edges(board.notes);
  const found =
    trace && board.notes.some((n) => n.claim.id === trace.id)
      ? explore(board.notes, trace.id, trace.withdraw)
      : undefined;
  function traceWith(next: Trace) {
    setTrace(next);
    const result = explore(board.notes, next.id, next.withdraw);
    announce("Tracing " + next.id + ": " + summary(result) + ".");
  }
  function untrace() {
    setTrace(undefined);
    announce("Dependency trace cleared.");
  }
  const review = board.notes
    .filter(
      (n) =>
        n.claim.itholdsReview || n.claim.links.some((l) => l.itholdsReview),
    )
    .map((n) => n.claim.id);
  const narrow = () => matchMedia("(max-width: 800px)").matches;
  useEffect(() => {
    if (folder) {
      if (narrow() || !folder.board.notes.length) setView("Canvas");
      setReady(true);
      return folder.watch((fresh) => {
        if (fresh) {
          setBoard(fresh);
          history.clear();
          show("");
          setBlank(false);
          if (!fresh.notes.length) setView("Canvas");
        }
        redraw((i) => i + 1);
      });
    }
    if (session) {
      if (narrow() || !session.board.notes.length) setView("Canvas");
      setReady(true);
      return;
    }
    try {
      const raw = localStorage.getItem(key);
      if (raw !== null) {
        const b = restore(raw);
        setBoard(b);
        if (!b.notes.length) setView("Canvas");
        select(b.notes[0]?.claim.id ?? "");
      }
      saved.current = raw;
    } catch {
      warn(
        "Cannot read stored map. Changes are temporary. Export before closing.",
      );
    }
    if (narrow()) setView("Canvas");
    setReady(true);
    function stale(e: StorageEvent) {
      if (!e.key || e.key === key)
        warn("Storage changed in another tab. Export edits before reloading.");
    }
    window.addEventListener("storage", stale);
    return () => window.removeEventListener("storage", stale);
  }, []);
  type Step = { group?: string; note?: string };
  function commit(next: Board, step: Step | false = {}) {
    if (step) {
      const t = typing.current;
      const group = t.alone ? undefined : step.group;
      history.record(board, step.note, group, Date.now(), t.composing);
      if (t.alone) history.seal();
      t.alone = false;
    }
    setBoard(next);
    if (source) {
      source.edit(next);
      return;
    }
    if (warning) return;
    try {
      if (localStorage.getItem(key) !== saved.current) throw Error();
      const raw = JSON.stringify(next);
      localStorage.setItem(key, raw);
      saved.current = raw;
    } catch {
      warn("Storage full, changed or unavailable. Export before closing.");
    }
  }
  function undo(redo = false) {
    const entry = redo ? history.redo(board) : history.undo(board);
    if (!entry) return;
    const target = entry.state;
    commit(target, false);
    setBlank(false);
    if (!target.notes.length) setView("Canvas");
    else if (entry.note && target.notes.some((n) => n.claim.id === entry.note))
      select(entry.note);
  }
  function open(id: string, focus = false) {
    history.seal();
    focusPage.current = focus;
    select(id);
    setPan(false);
    show("");
    if (narrow()) setView("Page");
    else if (view === "Canvas") setView("Both");
  }
  function add(point?: Point, claim?: string) {
    let i = 1,
      id = "";
    const taken = new Set(
      [
        ...board.notes.map((n) => n.claim.id),
        ...links.flatMap((e) => [e.to, e.from]),
        ...board.notes.map((n) => n.file.slice(0, -3)),
      ].map((s) => s.toLowerCase()),
    );
    do {
      id = "A" + String(i++).padStart(2, "0");
    } while (taken.has(id.toLowerCase()));
    let j = 0,
      p = point ?? position(j);
    while (
      !point &&
      Object.values(board.positions).some(
        (q) => Math.abs(p.x - q.x) < 280 && Math.abs(p.y - q.y) < 160,
      )
    )
      p = position(++j);
    // A folder cannot delete files, so undo must never cross an added note.
    if (folder) history.clear();
    commit(
      {
        ...board,
        notes: [...board.notes, note(id, claim ?? "New statement")],
        positions: { ...board.positions, [id]: p },
      },
      !folder && { note: id },
    );
    open(id);
    requestAnimationFrame(() => {
      const field = document.querySelector<HTMLTextAreaElement>("#statement");
      if (!claim) field?.select();
      else field?.focus();
    });
  }
  function openPalette() {
    if (modal) return;
    back.current = document.activeElement;
    show("Commands");
  }
  function refocus() {
    requestAnimationFrame(() => {
      const el = back.current;
      if (document.activeElement === document.body && el?.isConnected)
        (el as HTMLElement).focus?.();
    });
  }
  function closePalette() {
    show("");
    refocus();
  }
  // Commands run through the same paths as their buttons, so drafts, undo
  // and folder checks behave the same. Proposals can only be opened for
  // review here, never accepted.
  function palette(action: () => void) {
    show("");
    action();
    refocus();
  }
  function commands(): Command[] {
    const dark = document.documentElement.dataset.theme === "dark";
    const views = (["Page", "Both", "Canvas"] as const).filter(
      (v) =>
        v !== view &&
        (current || v === "Canvas") &&
        !(narrow() && v === "Both"),
    );
    const list: (Command | false | undefined)[] = [
      {
        id: "add",
        label: "Add atom",
        hint: "New statement",
        keys: "A",
        run: () => add(),
      },
      board.notes.length > 1 && {
        id: "connect",
        label: "Connect notes",
        hint: current && "From " + c.id,
        run: () => show("Connect notes"),
      },
      {
        id: "all",
        label: "All notes",
        hint: "List",
        run: () => show("All notes"),
      },
      board.notes.length > 1 && {
        id: "arrange",
        label: "Arrange notes",
        hint: "Layout",
        run: tidy,
      },
      history.past.length > 0 && {
        id: "undo",
        label: "Undo",
        keys: mac ? "⌘Z" : "Ctrl+Z",
        run: () => undo(),
      },
      history.future.length > 0 && {
        id: "redo",
        label: "Redo",
        keys: mac ? "⇧⌘Z" : "Ctrl+Shift+Z",
        run: () => undo(true),
      },
      ...views.map((v) => ({
        id: "view:" + v,
        label:
          v === "Both" ? "Show page and canvas" : "Show " + v.toLowerCase(),
        hint: "View",
        run: () => setView(v),
      })),
      current && {
        id: "mode",
        label: mode === "Write" ? "Preview note body" : "Write note body",
        hint: c.id,
        run: () => {
          setMode(mode === "Write" ? "Preview" : "Write");
          if (view === "Canvas") setView(narrow() ? "Page" : "Both");
        },
      },
      current && {
        id: "premise",
        label: c.itholdsAccepted
          ? "Clear starting point"
          : "Mark as starting point",
        hint: c.id,
        run: () => update(current, { itholdsAccepted: !c.itholdsAccepted }),
      },
      current && {
        id: "trace",
        label:
          found?.id === c.id
            ? "Clear dependency trace"
            : "Highlight dependencies",
        hint: c.id + " · upstream and downstream",
        run: () =>
          found?.id === c.id
            ? untrace()
            : traceWith({ id: c.id, withdraw: false }),
      },
      current && {
        id: "withdraw",
        label:
          found?.id === c.id && trace?.withdraw
            ? "Stop withdrawal preview"
            : "Preview withdrawing " + c.id,
        hint: "Impact · dependencies",
        run: () =>
          traceWith({
            id: c.id,
            withdraw: !(found?.id === c.id && trace?.withdraw),
          }),
      },
      found &&
        found.id !== c?.id && {
          id: "untrace",
          label: "Clear dependency trace",
          hint: found.id,
          run: untrace,
        },
      {
        id: "theme",
        label: dark ? "Use light theme" : "Use dark theme",
        hint: "Theme",
        run: () => document.getElementById("theme")?.click(),
      },
      current && { id: "export", label: "Export Markdown ZIP", run: download },
      folder && {
        id: "review",
        label: "Review proposal",
        hint: "MCP",
        run: () => show("Review proposal"),
      },
      !source && { id: "new", label: "New map", run: () => show("New map") },
      !source && {
        id: "import",
        label: "Import Markdown",
        run: () => input.current!.click(),
      },
    ];
    return list
      .filter((x): x is Command => !!x)
      .map((x) => ({ ...x, run: () => palette(x.run) }));
  }
  // Automatic layout only moves notes when asked and is one undo step.
  function tidy() {
    const next = { ...board.positions, ...arrange(board.notes) };
    const moved = board.notes.filter(
      ({ claim: { id } }) =>
        next[id].x !== board.positions[id]?.x ||
        next[id].y !== board.positions[id]?.y,
    ).length;
    announce(
      moved
        ? "Arranged " + moved + " notes. Undo restores the previous layout."
        : "Notes are already arranged.",
    );
    if (!moved) return;
    commit({ ...board, positions: next }, { note: c?.id });
    goHome((i) => i + 1);
  }
  function update(
    n: Note,
    patch: Partial<Note["claim"]>,
    body = n.body,
    field?: string,
  ) {
    commit(
      {
        ...board,
        notes: board.notes.map((item) =>
          item === n ? { ...n, body, claim: { ...n.claim, ...patch } } : item,
        ),
      },
      {
        note: n.claim.id,
        group: field && [field, n.claim.id, typing.current.kind].join(":"),
      },
    );
  }
  function unlink(e: Edge) {
    const owner = board.notes.find(
      (n) => n.claim.id === (e.joint ? e.to : e.from),
    )!;
    if (e.joint) {
      if (confirm("Remove this entire joint support group?"))
        update(owner, {
          jointSupport: owner.claim.jointSupport!.filter(
            (_, i) => i !== e.index,
          ),
        });
    } else
      update(owner, {
        links: owner.claim.links.filter((_, i) => i !== e.index),
      });
  }
  function remove() {
    if (
      !confirm(
        "Delete " +
          c.id +
          " and its outgoing links? References to this ID will remain unresolved.",
      )
    )
      return;
    const notes = board.notes.filter((n) => n !== current),
      positions = { ...board.positions };
    delete positions[c.id];
    commit({ ...board, notes, positions });
    select(notes[0]?.claim.id ?? "");
    if (!notes.length) setView("Canvas");
  }
  function download() {
    try {
      const blob = new Blob([new Uint8Array(archive(board.notes))], {
        type: "application/zip",
      });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "itholds.zip";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    } catch {
      fail("Could not export without loss. Check note text and metadata.");
    }
  }
  function replace(next: Board) {
    commit(next);
    select(next.notes[0]?.claim.id ?? "");
    setView(narrow() || !next.notes.length ? "Canvas" : "Both");
    show("");
    setPending(undefined);
    setPan(false);
  }
  // Notes link by filename in their prose. Only plain names in this folder
  // open in the canvas. Paths and other links stay outside the map.
  function follow(url: string) {
    let path = url.split(/[?#]/)[0];
    try {
      path = decodeURIComponent(path).replace(/^\.\//, "");
    } catch {
      return;
    }
    if (!path || /[/\\:]/.test(path)) return;
    return board.notes.find((n) => n.file === path || n.file === path + ".md")
      ?.claim.id;
  }
  function connection(edge: Edge) {
    const incoming = edge.to === c.id;
    const id = incoming ? edge.from : edge.to;
    const target = board.notes.find((n) => n.claim.id === id);
    return (
      <li
        className="connection"
        key={JSON.stringify([edge.type, edge.from, edge.to, edge.index])}
      >
        <button disabled={!target} onClick={() => open(id, true)}>
          <span className="id">{id}</span>
          <span>
            {target?.claim.claim ?? "Missing note"}
            <small>
              {target && <Verdict short finding={claims[id]} />}
              {edge.from} → {edge.to} · {edge.label}
              {edge.review && " · Needs review"}
            </small>
          </span>
        </button>
        <Tool
          name={"Remove " + edge.label + " " + edge.from + " to " + edge.to}
          action={() => unlink(edge)}
        >
          <X />
        </Tool>
      </li>
    );
  }
  function relations(incoming: boolean) {
    const groups = new Map<string, { hint: string; items: Edge[] }>();
    for (const e of links) {
      if ((incoming ? e.to : e.from) !== c.id) continue;
      const [name, hint] = describe(e, incoming);
      if (!groups.has(name)) groups.set(name, { hint, items: [] });
      groups.get(name)!.items.push(e);
    }
    return [...groups].map(([name, { hint, items }]) => (
      <div className="relation" key={name}>
        <h4>{name}</h4>
        <p>{hint}</p>
        <ul>{items.map(connection)}</ul>
      </div>
    ));
  }
  // The page keeps each note's reading position while views change.
  useLayoutEffect(() => {
    const el = page.current;
    if (!el || view === "Canvas") return;
    el.scrollTop = scrolls.current[c.id] ?? 0;
    if (focusPage.current) {
      focusPage.current = false;
      el.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
    }
  }, [c?.id, view]);
  // Undo and redo cover the map, including its text fields, so typed edits
  // and native undo commands share one grouped history. IME composition and
  // dialog fields keep their native behaviour.
  useEffect(() => {
    const t = typing.current;
    const inControls = (e: Event) =>
      controls.current && e.composedPath().includes(controls.current);
    const ours = (target: EventTarget | null) =>
      ready && !modal && !(target as HTMLElement).closest?.("dialog");
    function shortcut(e: KeyboardEvent) {
      if (inControls(e)) return;
      const key = e.key.toLowerCase();
      const command = (e.metaKey || e.ctrlKey) && !e.altKey;
      if (command && key === "k" && !e.shiftKey) {
        if (e.isComposing || t.composing || !ready) return;
        if (modal && modal !== "Commands") return;
        e.preventDefault();
        if (modal) closePalette();
        else openPalette();
        return;
      }
      if (command && (key === "z" || (key === "y" && e.ctrlKey))) {
        if (e.isComposing || t.composing || !ours(e.target)) return;
        e.preventDefault();
        undo(key === "y" || e.shiftKey);
        return;
      }
      if (
        !ready ||
        modal ||
        (e.target as HTMLElement).closest("textarea,input,select,dialog")
      )
        return;
      if (e.key === "Escape" && trace) {
        e.preventDefault();
        untrace();
        return;
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key === "a") {
        e.preventDefault();
        add();
      }
    }
    function input(e: InputEvent) {
      if (inControls(e)) return;
      const type = e.inputType;
      if (type === "historyUndo" || type === "historyRedo") {
        if (!ours(e.target)) return;
        e.preventDefault();
        undo(type === "historyRedo");
        return;
      }
      t.kind = type.startsWith("delete") ? "delete" : "insert";
      t.alone =
        /^(insertFromPaste|insertFromDrop|insertFromYank|insertReplacementText|insertTranspose|deleteByCut|deleteByDrag)/.test(
          type,
        );
      if (type === "insertLineBreak" || type === "insertParagraph")
        history.seal();
    }
    const seal = (e: FocusEvent) => {
      if (inControls(e)) return;
      t.alone = false;
      history.seal();
    };
    const compose = (e: CompositionEvent) => {
      if (inControls(e)) return;
      t.composing = e.type === "compositionstart";
    };
    document.addEventListener("keydown", shortcut);
    document.addEventListener("beforeinput", input, true);
    document.addEventListener("compositionstart", compose, true);
    document.addEventListener("compositionend", compose, true);
    document.addEventListener("focusin", seal);
    document.addEventListener("focusout", seal);
    return () => {
      document.removeEventListener("keydown", shortcut);
      document.removeEventListener("beforeinput", input, true);
      document.removeEventListener("compositionstart", compose, true);
      document.removeEventListener("compositionend", compose, true);
      document.removeEventListener("focusin", seal);
      document.removeEventListener("focusout", seal);
    };
  });
  const mac = /Mac|iP(hone|ad|od)/.test(navigator.platform);
  if (!ready) return null;
  return (
    <main>
      <h1 className="sr-only">
        Itholds canvas · {board.name || "Untitled map"}
      </h1>
      <header>
        <div className="identity">
          <div className="brand">
            <Brand />
          </div>
          {source ? (
            <span>{session ? session.label : "Local folder"}</span>
          ) : (
            <>
              {" "}
              <span>Local map</span>
              <input
                aria-label="Map name"
                value={board.name}
                placeholder="Untitled map"
                onChange={(e) =>
                  commit(
                    { ...board, name: e.target.value },
                    { group: "name:" + typing.current.kind },
                  )
                }
              />
            </>
          )}
        </div>
        <div className="views">
          {[
            ["Page", FileText],
            ["Both", Columns2],
            ["Canvas", Workflow],
          ].map(([name, Icon]) => (
            <button
              key={String(name)}
              aria-label={String(name)}
              disabled={!current && name !== "Canvas"}
              aria-pressed={view === name}
              onClick={() => setView(String(name))}
            >
              <Icon />
              <span>{String(name)}</span>
            </button>
          ))}
        </div>
        <div className="actions">
          <Tool
            name="Commands"
            keys={mac ? ["⌘K", "Meta+K"] : ["Ctrl+K", "Control+K"]}
            action={openPalette}
          >
            <Search />
          </Tool>
          <Tool
            name="Undo"
            keys={mac ? ["⌘Z", "Meta+Z"] : ["Ctrl+Z", "Control+Z"]}
            disabled={!history.past.length}
            action={() => undo()}
          >
            <Undo2 />
          </Tool>
          <Tool
            name="Redo"
            keys={
              mac
                ? ["⇧⌘Z", "Meta+Shift+Z"]
                : ["Ctrl+Shift+Z", "Control+Shift+Z Control+Y"]
            }
            disabled={!history.future.length}
            action={() => undo(true)}
          >
            <Redo2 />
          </Tool>
          <ThemeButton />
        </div>
      </header>
      {folder && (
        <div className="folder-status">
          <span role="status">{folder.message}</span>
          <button onClick={() => show("Review proposal")}>
            Review proposal
          </button>
          {folder.paused && (
            <>
              <button onClick={download} disabled={!current}>
                Export draft
              </button>
              {folder.canRetry && (
                <button onClick={() => void folder.sync()}>Retry</button>
              )}
              <button
                onClick={() => {
                  if (confirm("Discard unsaved edits and load the folder?"))
                    void folder.sync(true);
                }}
              >
                Load disk
              </button>
            </>
          )}
        </div>
      )}
      {session && (
        <div className="folder-status" ref={controls}>
          {session.controls}
        </div>
      )}
      {warning && <div role="alert">{warning}</div>}
      {error && (
        <div role="alert">
          {error}
          <Tool name="Dismiss" action={() => fail("")}>
            <X />
          </Tool>
        </div>
      )}
      {review.length > 0 && (
        <button className="review" onClick={() => show("All notes")}>
          Review flagged notes or links ({review.length}). They already count in
          checks.
        </button>
      )}
      <div className="workspace" data-view={view}>
        <section aria-label="Canvas">
          <Graph
            board={board}
            active={c?.id}
            findings={claims}
            open={open}
            pan={pan}
            home={home}
            found={found}
            add={add}
            move={(id, p, nudge) =>
              commit(
                { ...board, positions: { ...board.positions, [id]: p } },
                { note: id, group: nudge ? "move:" + id : undefined },
              )
            }
          />
          <div className="rail tools">
            <Tool name="Select" pressed={!pan} action={() => setPan(false)}>
              <MousePointer2 />
            </Tool>
            <Tool name="Pan" pressed={pan} action={() => setPan(true)}>
              <Hand />
            </Tool>
            <Tool
              name="Add atom"
              className="split"
              keys={["A", "A"]}
              action={() => add()}
            >
              <SquarePlus />
            </Tool>
            <Tool
              name="Connect notes"
              disabled={board.notes.length < 2}
              action={() => show("Connect notes")}
            >
              <MoveUpRight />
            </Tool>
            <Tool name="All notes" action={() => show("All notes")}>
              <List />
            </Tool>
            <Tool
              name="Arrange notes"
              disabled={board.notes.length < 2}
              action={tidy}
            >
              <Network />
            </Tool>
            {!source && (
              <>
                {" "}
                <Tool
                  name="New map"
                  className="split"
                  action={() => show("New map")}
                >
                  <FilePlus2 />
                </Tool>
                <Tool
                  name="Import Markdown"
                  action={() => input.current!.click()}
                >
                  <Upload />
                </Tool>
              </>
            )}
            <Tool
              name="Export Markdown ZIP"
              className={source ? "split" : undefined}
              disabled={!current}
              action={download}
            >
              <Download />
            </Tool>
          </div>
          {found && (
            <TraceBar found={found} set={traceWith} clear={untrace} />
          )}
          <p className="sr-only" aria-live="polite">
            {notice}
          </p>
          <input
            hidden
            type="file"
            multiple
            accept=".md"
            ref={input}
            onChange={async (e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = "";
              if (!files.length) return;
              fail("");
              try {
                setPending(await readFiles(files));
                show("Import notes");
              } catch (err) {
                fail("Import cancelled. " + String(err).slice(0, 220));
              }
            }}
          />
        </section>
        {current && (
          <aside
            key={c.id}
            ref={page}
            aria-labelledby="page-title"
            onScroll={(e) => {
              if (e.currentTarget.clientHeight)
                scrolls.current[c.id] = e.currentTarget.scrollTop;
            }}
          >
            <div className="row">
              <FileText />
              Atom page
              <Tool
                name={view === "Page" ? "Collapse page" : "Expand page"}
                pressed={view === "Page"}
                action={() => setView(view === "Page" ? "Both" : "Page")}
              >
                {view === "Page" ? <Shrink /> : <Expand />}
              </Tool>
              <Tool name="Close page" action={() => setView("Canvas")}>
                <X />
              </Tool>
            </div>
            <h2 className="sr-only" id="page-title" tabIndex={-1}>
              Atom {c.id}: {c.claim}
            </h2>
            <div className="meta" aria-live="polite">
              <span className="id">{c.id}</span>
              <Verdict finding={claims[c.id]} />
            </div>
            {c.itholdsReview && (
              <p className="review">
                This statement needs review and already counts in checks.
              </p>
            )}
            {c.title !== c.claim && <div className="subtitle">{c.title}</div>}
            <textarea
              id="statement"
              aria-label="Statement"
              rows={1}
              value={blank ? "" : c.claim}
              placeholder="Write a statement"
              onBlur={() => setBlank(false)}
              onChange={(e) => {
                const claim = e.target.value;
                setBlank(!claim.trim());
                if (claim.trim())
                  update(
                    current,
                    {
                      claim,
                      ...(c.title === c.claim ? { title: claim } : {}),
                    },
                    current.body,
                    "statement",
                  );
              }}
            />
            {blank && (
              <small>
                Enter a statement or leave the field to restore the previous
                one.
              </small>
            )}
            <div className="row body-mode" role="group" aria-label="Body mode">
              {(
                [
                  ["Write", PencilLine],
                  ["Preview", Eye],
                ] as const
              ).map(([name, Icon]) => (
                <button
                  key={name}
                  aria-pressed={mode === name}
                  onClick={() => setMode(name)}
                >
                  <Icon />
                  {name}
                </button>
              ))}
            </div>
            {mode === "Write" ? (
              <textarea
                aria-label="Note body"
                rows={2}
                value={current.body}
                placeholder="Write a note in Markdown…"
                onChange={(e) => update(current, {}, e.target.value, "body")}
              />
            ) : (
              <div className="prose" aria-label="Rendered note">
                {current.body.trim() ? (
                  <Markdown
                    source={current.body}
                    follow={follow}
                    open={(id) => open(id, true)}
                  />
                ) : (
                  <p className="subtitle">No note yet.</p>
                )}
              </div>
            )}
            <label className="premise">
              <input
                type="checkbox"
                checked={!!c.itholdsAccepted}
                onChange={() =>
                  update(current, { itholdsAccepted: !c.itholdsAccepted })
                }
              />
              Starting point
            </label>
            <div
              className="reason"
              aria-live="polite"
              data-state={claims[c.id].state}
            >
              <h3>Why it shows {claims[c.id].state}</h3>
              <p>{explain(claims[c.id])}</p>
            </div>
            <Dependencies
              id={c.id}
              trace={trace}
              found={found}
              board={board}
              claims={claims}
              set={traceWith}
              clear={untrace}
              open={(id) => open(id, true)}
            />
            <section className="links" aria-labelledby="incoming">
              <h3 id="incoming">Incoming links</h3>
              {links.some((e) => e.to === c.id) ? (
                relations(true)
              ) : (
                <p className="subtitle">No notes link here yet.</p>
              )}
            </section>
            <section className="links" aria-labelledby="outgoing">
              <div className="row">
                <h3 id="outgoing">Links from this atom</h3>
                <Tool
                  name="Add link"
                  disabled={board.notes.length < 2}
                  action={() => show("Connect notes")}
                >
                  <Link2 />
                  <Plus />
                </Tool>
              </div>
              {links.some((e) => e.from === c.id) ? (
                relations(false)
              ) : (
                <p className="subtitle">This atom links nowhere yet.</p>
              )}
            </section>
            {!folder && (
              <button className="delete" onClick={remove}>
                <Trash2 />
                Delete atom
              </button>
            )}
          </aside>
        )}
      </div>
      {modal && (
        <Modal
          title={modal}
          close={modal === "Commands" ? closePalette : () => show("")}
        >
          {modal === "Commands" && (
            <Palette
              notes={board.notes}
              commands={commands()}
              go={(id) => palette(() => open(id, true))}
              create={(claim) => palette(() => add(undefined, claim))}
            />
          )}
          {modal === "Review proposal" && folder && (
            <ProposalReview folder={folder} close={() => show("")} />
          )}
          {modal === "All notes" &&
            board.notes.map((n) => (
              <button
                className="entry"
                key={n.claim.id}
                onClick={() => open(n.claim.id)}
              >
                {n.claim.id} · {n.claim.claim}
                {review.includes(n.claim.id) && " · Needs review"}
                <Verdict finding={claims[n.claim.id]} />
              </button>
            ))}
          {modal === "Connect notes" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const data = new FormData(e.currentTarget),
                  to = String(data.get("to"));
                const link: Link =
                  kind === "descriptive"
                    ? {
                        type: kind,
                        to,
                        label: String(data.get("label")).trim(),
                      }
                    : { type: kind, to };
                if (
                  !c.links.some(
                    (l) =>
                      l.type === kind &&
                      l.to === to &&
                      (l.type !== "descriptive" ||
                        link.type !== "descriptive" ||
                        l.label === link.label),
                  )
                )
                  update(current, { links: [...c.links, link] });
                show("");
              }}
            >
              <p>
                {c.id} · {c.claim}
              </p>
              <select
                aria-label="Link type"
                value={kind}
                onChange={(e) => setKind(e.target.value as Link["type"])}
              >
                {[
                  "supports",
                  "partly_supports",
                  "contradicts",
                  "descriptive",
                ].map((k) => (
                  <option value={k} key={k}>
                    {k.replace("_", " ")}
                  </option>
                ))}
              </select>
              {kind === "descriptive" && (
                <input
                  name="label"
                  required
                  pattern=".*\S.*"
                  placeholder="Link label"
                  aria-label="Link label"
                />
              )}
              <select aria-label="Target" name="to">
                {board.notes
                  .filter((n) => n !== current)
                  .map(({ claim: t }) => (
                    <option key={t.id} value={t.id}>
                      {t.id} · {t.claim}
                    </option>
                  ))}
              </select>
              <button className="primary">Connect</button>
            </form>
          )}
          {(modal === "New map" || modal === "Import notes") && (
            <>
              <p>
                {modal === "Import notes"
                  ? "Import " + pending!.notes.length + " notes? "
                  : ""}
                This replaces the current map on this device. Export a copy
                first to keep it.
              </p>
              <button onClick={download} disabled={!current}>
                <Download />
                Export current map
              </button>
              <button
                className="primary"
                onClick={() =>
                  replace(
                    modal === "Import notes"
                      ? pending!
                      : { name: "Untitled map", notes: [], positions: {} },
                  )
                }
              >
                Replace map
              </button>
            </>
          )}
        </Modal>
      )}
    </main>
  );
}
