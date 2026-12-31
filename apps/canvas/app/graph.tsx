import { useEffect, useRef, useState } from "react";
import {
  CircleCheck,
  Diamond,
  OctagonX,
  FileText,
  Pin,
  Minus,
  Plus,
  Maximize,
} from "lucide-react";
import {
  edges,
  type Board,
  type Finding,
  type Point,
  type Edge,
  type Exploration,
} from "./model";
import { roleNames } from "./trace";
import { phases } from "./phases";

export function Verdict({
  finding: f,
  short = false,
}: {
  finding: Finding;
  short?: boolean;
}) {
  const Icon =
    f.reason === "accepted" && short
      ? Pin
      : f.state === "Holds"
        ? CircleCheck
        : f.state === "Gap"
          ? Diamond
          : OctagonX;
  return (
    <span
      className="status"
      style={{
        color:
          Icon === Pin
            ? "var(--muted)"
            : f.state === "Gap"
              ? "var(--gap)"
              : f.state === "Holds"
                ? "var(--holds)"
                : "var(--conflict)",
      }}
    >
      <Icon />
      {Icon === Pin ? "Premise" : f.state}
    </span>
  );
}

function Arrow({
  a,
  b,
  edge,
  trace,
}: {
  a?: Point;
  b?: Point;
  edge: Edge;
  trace?: string;
}) {
  if (!a || !b || a === b) return null;
  const dx = b.x - a.x,
    dy = b.y - a.y,
    horizontal = Math.abs(dx) > Math.abs(dy) * 1.4;
  const sx = Math.sign(dx),
    sy = Math.sign(dy);
  const x =
    a.x + 130 + (horizontal ? 134 * sx : Math.max(-70, Math.min(70, dx * 0.3)));
  const y =
    a.y + 68 + (horizontal ? Math.max(-30, Math.min(30, dy * 0.25)) : 72 * sy);
  const u = b.x + 130 - (horizontal ? 140 * sx : 0),
    v =
      b.y +
      68 -
      (horizontal ? Math.max(-30, Math.min(30, dy * 0.25)) : 78 * sy);
  const c = horizontal ? (u - x) * 0.48 : 0,
    d = horizontal ? 0 : (v - y) * 0.5;
  const angle = horizontal ? (sx > 0 ? 0 : 180) : sy > 0 ? 90 : -90;
  const partial = edge.type === "partly_supports";
  return (
    <g
      data-trace={trace}
      style={{
        color:
          edge.type === "contradicts"
            ? "var(--conflict)"
            : partial
              ? "var(--gap)"
              : "var(--line)",
      }}
    >
      <path
        strokeDasharray={partial ? "8 6" : undefined}
        d={`M${x} ${y}c${c} ${d} ${u - x - c} ${v - y - d} ${u - x} ${v - y}`}
      />
      <path
        transform={`translate(${u} ${v}) rotate(${angle})`}
        d="M-13 -7Q-5 -2 0 0L-13 7"
      />
      <text x={(x + u) / 2} y={(y + v) / 2 + 4} textAnchor="middle">
        {edge.label.slice(0, 22)}
      </text>
    </g>
  );
}

type Props = {
  board: Board;
  active: string;
  findings: Record<string, Finding>;
  open: (id: string) => void;
  move: (id: string, p: Point, nudge?: boolean) => void;
  add: (p?: Point) => void;
  pan: boolean;
  // Changing this scrolls the canvas back to its start.
  home?: number;
  found?: Exploration;
};
export function Graph({
  board,
  active,
  findings,
  open,
  move,
  add,
  pan,
  home,
  found,
}: Props) {
  const changed = new Map(found?.changes?.map((c) => [c.id, c]));
  const frame = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [drag, setDrag] = useState<{ id: string; position: Point }>();
  const positions = drag
    ? { ...board.positions, [drag.id]: drag.position }
    : board.positions;
  const width = Math.max(
    1000,
    ...Object.values(board.positions).map((p) => p.x + 320),
  );
  const height = Math.max(
    760,
    ...Object.values(board.positions).map((p) => p.y + 210),
  );
  function fit() {
    const el = frame.current!;
    setZoom(
      Math.max(
        0.72,
        Math.min(1.25, el.clientWidth / width, el.clientHeight / height),
      ),
    );
  }
  // Fit once the canvas is visible, then keep the zoom and scroll position
  // while the page view hides or narrows it. A hidden viewport has no size
  // and the browser drops its scroll offset.
  const scroll = useRef<Point>(undefined);
  const hidden = useRef(true);
  function reveal() {
    if (active)
      frame.current
        ?.querySelector(`[data-id="${active}"]`)
        ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  useEffect(() => {
    const el = frame.current!;
    const observer = new ResizeObserver(() => {
      if (!el.clientWidth) {
        hidden.current = true;
        return;
      }
      if (!hidden.current) return;
      hidden.current = false;
      if (!scroll.current) {
        fit();
        scroll.current = { x: el.scrollLeft, y: el.scrollTop };
      } else {
        el.scrollTo(scroll.current.x, scroll.current.y);
        reveal();
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [width, height, active]);
  useEffect(reveal, [active, zoom]);
  useEffect(() => {
    if (!home) return;
    frame.current!.scrollTo(0, 0);
    scroll.current = { x: 0, y: 0 };
  }, [home]);
  const start = useRef<
    { id: string; x: number; y: number; origin: Point } | undefined
  >(undefined);
  function location(e: React.PointerEvent) {
    const s = start.current!;
    const factor = s.id ? zoom : -1;
    return {
      x: Math.max(
        s.id ? 8 : 0,
        Math.round(s.origin.x + (e.clientX - s.x) / factor),
      ),
      y: Math.max(
        s.id ? 8 : 0,
        Math.round(s.origin.y + (e.clientY - s.y) / factor),
      ),
    };
  }
  return (
    <div className="drawing">
      <div
        className="viewport"
        ref={frame}
        onScroll={(e) => {
          const el = e.currentTarget;
          if (el.clientWidth)
            scroll.current = { x: el.scrollLeft, y: el.scrollTop };
        }}
        style={{
          backgroundSize: 20 * zoom + "px " + 20 * zoom + "px",
          cursor: pan ? "grab" : "default",
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          const el = e.currentTarget;
          const node = (e.target as HTMLElement).closest<HTMLElement>(
            "[data-id]",
          );
          const id = pan ? "" : (node?.dataset.id ?? "");
          start.current = {
            id,
            x: e.clientX,
            y: e.clientY,
            origin: id ? positions[id] : { x: el.scrollLeft, y: el.scrollTop },
          };
          (node ?? el).setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const s = start.current;
          if (!s) return;
          const position = location(e);
          if (s.id) setDrag({ id: s.id, position });
          else e.currentTarget.scrollTo(position.x, position.y);
        }}
        onPointerCancel={() => {
          start.current = undefined;
          setDrag(undefined);
        }}
        onPointerUp={(e) => {
          const s = start.current;
          if (!s) return;
          if (s.id && Math.hypot(s.x - e.clientX, s.y - e.clientY) > 3)
            move(s.id, location(e));
          start.current = undefined;
          setDrag(undefined);
        }}
        onDoubleClick={(e) => {
          if (!(e.target as HTMLElement).closest("button") && !pan) {
            const el = e.currentTarget,
              r = el.getBoundingClientRect();
            add({
              x: Math.max(8, (e.clientX - r.left + el.scrollLeft) / zoom - 130),
              y: Math.max(8, (e.clientY - r.top + el.scrollTop) / zoom - 68),
            });
          }
        }}
      >
        <div
          style={{
            width: width * zoom,
            height: height * zoom,
            overflow: "hidden",
          }}
        >
          <div
            className="world"
            style={{ width, height, transform: `scale(${zoom})` }}
          >
            {board.sketch && (
              <>
                {phases}
                <span className="hand">same Moon, different view</span>
              </>
            )}
            <svg
              className="wires"
              aria-hidden
              data-tracing={found ? "" : undefined}
            >
              {edges(board.notes).map((edge, i) => (
                <Arrow
                  key={i}
                  a={
                    Object.hasOwn(positions, edge.from)
                      ? positions[edge.from]
                      : undefined
                  }
                  b={
                    Object.hasOwn(positions, edge.to)
                      ? positions[edge.to]
                      : undefined
                  }
                  edge={edge}
                  trace={
                    found &&
                    (edge.type === "supports" || edge.joint
                      ? found.wires[edge.from + ">" + edge.to]
                      : undefined)
                  }
                />
              ))}
            </svg>
            {board.notes.map(({ claim: c }) => {
              const role = found?.roles[c.id];
              const change = changed.get(c.id);
              return (
              <button
                key={c.id}
                data-id={c.id}
                data-trace={found ? (role ?? "none") : undefined}
                data-change={change ? "" : undefined}
                className="atom"
                style={{ left: positions[c.id].x, top: positions[c.id].y }}
                aria-pressed={active === c.id}
                onClick={() => {
                  if (!pan) open(c.id);
                }}
                onKeyDown={(e) => {
                  const delta: Record<string, number[]> = {
                    ArrowUp: [0, -12],
                    ArrowDown: [0, 12],
                    ArrowLeft: [-12, 0],
                    ArrowRight: [12, 0],
                  };
                  if (!Object.hasOwn(delta, e.key)) return;
                  e.preventDefault();
                  const [x, y] = delta[e.key];
                  move(
                    c.id,
                    {
                      x: Math.max(8, positions[c.id].x + x),
                      y: Math.max(8, positions[c.id].y + y),
                    },
                    true,
                  );
                }}
              >
                <svg className="contour" aria-hidden>
                  <path d="M1 12 Q0 0 11 1 Q111 -1 248 1 Q261 0 259 14 Q261 79 259 126 Q260 137 246 135 Q139 137 12 135 Q-1 136 1 124 Q-1 54 1 10 M5 3 Q28 0 85 2 M257 82 Q262 137 248 134 L210 134" />
                </svg>
                <span className="meta">
                  <FileText />
                  <span>{c.id}</span>
                  <Verdict short finding={findings[c.id]} />
                </span>
                <strong>{c.claim}</strong>
                {(role || change) && (
                  <span className="trace-tag">
                    {role &&
                      (role === "source" && found?.changes
                        ? "Withdrawn in preview"
                        : roleNames[role])}
                    {role && change && " · "}
                    {change && change.from + " → " + change.to}
                  </span>
                )}
              </button>
              );
            })}
          </div>
        </div>
      </div>
      {!board.notes.length && (
        <div className="empty">
          <em>start with what you know</em>
          <h2>Add your first statement</h2>
          <button className="primary" onClick={() => add()}>
            Add atom
          </button>
        </div>
      )}
      <div className="zoom tools">
        <button
          aria-label="Zoom out"
          onClick={() => setZoom(Math.max(0.1, zoom / 1.2))}
        >
          <Minus />
        </button>
        <button onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</button>
        <button
          aria-label="Zoom in"
          onClick={() => setZoom(Math.min(3, zoom * 1.2))}
        >
          <Plus />
        </button>
        <button
          aria-label="Fit map"
          onClick={() => {
            const el = frame.current!;
            setZoom(Math.min(el.clientWidth / width, el.clientHeight / height));
            el.scrollTo(0, 0);
          }}
        >
          <Maximize />
        </button>
      </div>
    </div>
  );
}
