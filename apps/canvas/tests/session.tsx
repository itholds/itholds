import { useState } from "react";
import { createRoot } from "react-dom/client";
import { Canvas } from "../app/editor";
import { sample } from "../app/model";

function Example() {
  const [edits, count] = useState(0);
  const [board, setBoard] = useState(() => {
    const initial = structuredClone(sample);
    initial.notes[0].claim.claim = "The bridge is closed.";
    return initial;
  });
  return (
    <Canvas
      session={{
        board,
        edit(next) {
          count((n) => n + 1);
          setBoard(next);
        },
        label: "Example",
        controls: (
          <>
            <input aria-label="Title" />
            <span role="status" data-edits={edits}>
              {board.notes[0]?.claim.claim}
            </span>
          </>
        ),
      }}
    />
  );
}

createRoot(document.getElementById("root")!).render(
  location.pathname === "/" ? <Canvas /> : <Example />,
);
