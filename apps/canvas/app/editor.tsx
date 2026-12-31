import { useState, useRef, useEffect, type ReactNode } from "react";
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
  X,
  Trash2,
  Plus,
  Link2,
} from "lucide-react";
import { Brand } from "./brand";
import { ThemeButton } from "./theme";
import { Graph, Verdict } from "./graph";
import {
  archive,
  readFiles,
  note,
  restore,
  position,
  evaluate,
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
function Tool({
  name,
  action,
  children,
  pressed,
  disabled,
}: {
  name: string;
  action: () => void;
  children: ReactNode;
  pressed?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      title={name}
      aria-label={name}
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
    <dialog aria-label={title} ref={ref} onCancel={close}>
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
export function Canvas({ folder }: { folder?: Folder }) {
  const [, redraw] = useState(0);
  const [board, setBoard] = useState<Board>(folder?.board ?? sample);
  const [ready, setReady] = useState(false);
  const [blank, setBlank] = useState(false);
  const [warning, warn] = useState("");
  const [active, select] = useState(folder?.board.notes[0]?.claim.id ?? "A03");
  const [view, setView] = useState("Both");
  const [pan, setPan] = useState(false);
  const [modal, show] = useState("");
  const [kind, setKind] = useState<Link["type"]>("supports");
  const [pending, setPending] = useState<Board>();
  const [error, fail] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const saved = useRef<string | null>(null);
  const past = useRef<Board[]>([]);
  const future = useRef<Board[]>([]);
  const current =
    board.notes.find((n) => n.claim.id === active) ?? board.notes[0];
  const c = current?.claim;
  const { claims } = evaluate(board.notes);
  const links = edges(board.notes);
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
          past.current = [];
          future.current = [];
          show("");
          setBlank(false);
          if (!fresh.notes.length) setView("Canvas");
        }
        redraw((i) => i + 1);
      });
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
  function commit(next: Board, history = true) {
    if (history) {
      past.current = [...past.current.slice(-39), board];
      future.current = [];
    }
    setBoard(next);
    if (folder) {
      folder.edit(next);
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
    const target = (redo ? future : past).current.pop();
    if (target) {
      (redo ? past : future).current.push(board);
      commit(target, false);
      if (!target.notes.length) setView("Canvas");
    }
  }
  function open(id: string) {
    select(id);
    setPan(false);
    show("");
    if (narrow()) setView("Page");
    else if (view === "Canvas") setView("Both");
  }
  function add(point?: Point) {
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
    if (folder) {
      past.current = [];
      future.current = [];
    }
    commit(
      {
        ...board,
        notes: [...board.notes, note(id, "New statement")],
        positions: { ...board.positions, [id]: p },
      },
      !folder,
    );
    open(id);
    requestAnimationFrame(() =>
      document.querySelector<HTMLTextAreaElement>("#statement")?.select(),
    );
  }
  function update(n: Note, patch: Partial<Note["claim"]>, body = n.body) {
    commit({
      ...board,
      notes: board.notes.map((item) =>
        item === n ? { ...n, body, claim: { ...n.claim, ...patch } } : item,
      ),
    });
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
  function connection(edge: Edge, i: number) {
    const incoming = edge.to === c.id;
    const id = incoming ? edge.from : edge.to;
    const target = board.notes.find((n) => n.claim.id === id);
    return (
      <div className="connection" key={i}>
        <button disabled={!target} onClick={() => open(id)}>
          <span>{id}</span>
          <span>
            {target?.claim.claim ?? "Missing note"}
            <small>
              {edge.from} → {edge.to} · {edge.label}
              {edge.review && " · Needs review"}
              {edge.joint ? " #" + (edge.index + 1) : ""}
            </small>
          </span>
        </button>
        <Tool
          name={"Remove " + edge.label + " " + edge.from + " to " + edge.to}
          action={() => unlink(edge)}
        >
          <X />
        </Tool>
      </div>
    );
  }
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (
        !ready ||
        modal ||
        (e.target as HTMLElement).closest("textarea,input,select,dialog")
      )
        return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        undo(e.shiftKey);
      }
      if (!e.ctrlKey && !e.metaKey && e.key === "a") {
        e.preventDefault();
        add();
      }
    }
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  });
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
          {folder ? (
            <span>Local folder</span>
          ) : (
            <>
              {" "}
              <span>Local map</span>
              <input
                aria-label="Map name"
                value={board.name}
                placeholder="Untitled map"
                onChange={(e) => commit({ ...board, name: e.target.value })}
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
            name="Undo"
            disabled={!past.current.length}
            action={() => undo()}
          >
            <Undo2 />
          </Tool>
          <Tool
            name="Redo"
            disabled={!future.current.length}
            action={() => undo(true)}
          >
            <Redo2 />
          </Tool>
          <ThemeButton />
        </div>
      </header>
      {folder && (
        <div className="folder-status" role="status">
          {folder.message}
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
            add={add}
            move={(id, p) =>
              commit({ ...board, positions: { ...board.positions, [id]: p } })
            }
          />
          <div className="rail tools">
            <Tool name="Select" pressed={!pan} action={() => setPan(false)}>
              <MousePointer2 />
            </Tool>
            <Tool name="Pan" pressed={pan} action={() => setPan(true)}>
              <Hand />
            </Tool>
            <Tool name="Add atom" action={() => add()}>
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
            {!folder && (
              <>
                {" "}
                <Tool name="New map" action={() => show("New map")}>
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
              disabled={!current}
              action={download}
            >
              <Download />
            </Tool>
          </div>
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
          <aside key={c.id}>
            <h2 className="sr-only">Atom {c.id}</h2>
            <div className="row">
              <FileText />
              Atom page
              <Tool
                name="Expand page"
                action={() => setView(view === "Page" ? "Both" : "Page")}
              >
                <Expand />
              </Tool>
              <Tool name="Close page" action={() => setView("Canvas")}>
                <X />
              </Tool>
            </div>
            <div className="meta" aria-live="polite">
              {c.id}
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
                  update(current, {
                    claim,
                    ...(c.title === c.claim ? { title: claim } : {}),
                  });
              }}
            />
            {blank && (
              <small>
                Enter a statement or leave the field to restore the previous
                one.
              </small>
            )}
            <textarea
              aria-label="Note body"
              rows={2}
              value={current.body}
              placeholder="Write a note…"
              onChange={(e) => update(current, {}, e.target.value)}
            />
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
            {links.some((e) => e.to === c.id) && (
              <>
                <h3>Incoming links</h3>
                {links.filter((e) => e.to === c.id).map(connection)}
              </>
            )}
            <div
              className="reason"
              aria-live="polite"
              data-state={claims[c.id].state}
            >
              <Verdict finding={claims[c.id]} />
              <p>{explain(claims[c.id])}</p>
            </div>
            <div className="row">
              <h3>Links from this atom</h3>
              <Tool
                name="Add link"
                disabled={board.notes.length < 2}
                action={() => show("Connect notes")}
              >
                <Link2 />
                <Plus />
              </Tool>
            </div>
            {links.filter((e) => e.from === c.id).map(connection)}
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
        <Modal title={modal} close={() => show("")}>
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
