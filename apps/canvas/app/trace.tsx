import { GitFork, Eye, X } from "lucide-react";
import type { Board, Exploration, Finding, Role } from "./model";

export type Trace = { id: string; withdraw: boolean };

export const roleNames: Record<Role, string> = {
  source: "Traced",
  upstream: "Upstream",
  downstream: "Downstream",
  cycle: "Cycle",
};

export function summary(found: Exploration) {
  const parts = [
    found.upstream.length + " upstream",
    found.downstream.length + " downstream",
  ];
  if (found.changes)
    parts.push(
      found.changes.length === 1
        ? "1 state change"
        : found.changes.length + " state changes",
    );
  return parts.join(" · ");
}

// Shown over the canvas while a trace is active. It names the traced note so
// the highlight never depends on colour alone.
export function TraceBar({
  found,
  set,
  clear,
}: {
  found: Exploration;
  set: (t: Trace) => void;
  clear: () => void;
}) {
  const withdraw = !!found.changes;
  return (
    <div className="trace-bar tools" role="group" aria-label="Dependency trace">
      <span>
        <strong>{found.id}</strong> · {summary(found)}
      </span>
      <button
        aria-pressed={withdraw}
        onClick={() => set({ id: found.id, withdraw: !withdraw })}
      >
        <Eye />
        Preview withdrawal
      </button>
      <button aria-label="Clear dependency trace" title="Clear (Esc)" onClick={clear}>
        <X />
      </button>
    </div>
  );
}

function Item({
  id,
  board,
  claims,
  detail,
  change,
  open,
}: {
  id: string;
  board: Board;
  claims: Record<string, Finding>;
  detail: string;
  change?: boolean;
  open: (id: string) => void;
}) {
  const note = board.notes.find((n) => n.claim.id === id);
  return (
    <li className="connection">
      <button disabled={!note} onClick={() => open(id)}>
        <span className="id">{id}</span>
        <span>
          {note?.claim.claim ?? "Missing note"}
          <small>
            {detail}
            {note && !change && " · " + claims[id].state}
          </small>
        </span>
      </button>
    </li>
  );
}

// The page section for the open note. It can start a trace for this note or
// describe how the note relates to a trace started elsewhere.
export function Dependencies({
  id,
  trace,
  found,
  board,
  claims,
  set,
  clear,
  open,
}: {
  id: string;
  trace?: Trace;
  found?: Exploration;
  board: Board;
  claims: Record<string, Finding>;
  set: (t: Trace) => void;
  clear: () => void;
  open: (id: string) => void;
}) {
  const mine = found && found.id === id;
  const role = found?.roles[id];
  const step = (d: { depth: number; joint: boolean }) =>
    (d.depth === 1 ? "Direct" : d.depth + " steps away") +
    (d.joint ? " · joint support" : "");
  return (
    <section className="links dependencies" aria-labelledby="dependencies">
      <h3 id="dependencies">Dependencies</h3>
      <p className="subtitle">
        Follows full and joint support, the links checks use. Previews never
        change notes.
      </p>
      <div className="row trace-actions">
        <button
          aria-pressed={!!mine}
          onClick={() =>
            mine ? clear() : set({ id, withdraw: false })
          }
        >
          <GitFork />
          Highlight dependencies
        </button>
        <button
          aria-pressed={!!mine && !!trace?.withdraw}
          onClick={() =>
            set({ id, withdraw: !(mine && trace?.withdraw) })
          }
        >
          <Eye />
          Preview withdrawing {id}
        </button>
      </div>
      {found && !mine && (
        <p className="trace-note" aria-live="polite">
          Tracing {found.id}.{" "}
          {role
            ? "This note is " +
              (role === "cycle"
                ? "in a support cycle with it."
                : role + " of it.")
            : "This note is outside its support chain."}
          {found.changes?.some((c) => c.id === id) &&
            " Withdrawing it changes this note."}
        </p>
      )}
      {mine && (
        <div aria-live="polite">
          {found.cycle.length > 0 && (
            <p className="trace-note">
              In a support cycle with{" "}
              {found.cycle.filter((c) => c !== id).join(", ") || "itself"}. A
              cycle cannot make its notes hold without a starting point.
            </p>
          )}
          {found.changes && (
            <div className="relation">
              <h4>If {id} is withdrawn</h4>
              <p>
                Preview of removing {id} and its links, as{" "}
                <code>itholds impact</code> reports it. Nothing is saved.
              </p>
              {found.changes.length ? (
                <ul aria-label="State changes">
                  {found.changes.map((c) => (
                    <Item
                      key={c.id}
                      id={c.id}
                      board={board}
                      claims={claims}
                      detail={c.from + " → " + c.to}
                      change
                      open={open}
                    />
                  ))}
                </ul>
              ) : (
                <p className="subtitle">No other note changes state.</p>
              )}
            </div>
          )}
          <div className="relation">
            <h4>Upstream</h4>
            <p>Notes that can supply support to {id}.</p>
            {found.upstream.length ? (
              <ul aria-label="Upstream">
                {found.upstream.map((d) => (
                  <Item
                    key={d.id}
                    id={d.id}
                    board={board}
                    claims={claims}
                    detail={step(d)}
                    open={open}
                  />
                ))}
              </ul>
            ) : (
              <p className="subtitle">Nothing supports {id}.</p>
            )}
          </div>
          <div className="relation">
            <h4>Downstream</h4>
            <p>Notes that can rely on {id} for support.</p>
            {found.downstream.length ? (
              <ul aria-label="Downstream">
                {found.downstream.map((d) => (
                  <Item
                    key={d.id}
                    id={d.id}
                    board={board}
                    claims={claims}
                    detail={step(d)}
                    open={open}
                  />
                ))}
              </ul>
            ) : (
              <p className="subtitle">No note relies on {id}.</p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
