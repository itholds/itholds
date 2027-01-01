import { useState } from "react";
import { createRoot } from "react-dom/client";
import { Canvas } from "../app/editor";
import { sample } from "../app/model";

function Example() {
  const [board, edit] = useState(() => {
    const initial = structuredClone(sample);
    initial.notes[0].claim.claim = "The bridge is closed.";
    return initial;
  });
  return (
    <Canvas
      session={{
        board,
        edit,
        label: "Example",
        controls: <span role="status">{board.notes[0]?.claim.claim}</span>,
      }}
    />
  );
}

createRoot(document.getElementById("root")!).render(
  location.pathname === "/" ? <Canvas /> : <Example />,
);
