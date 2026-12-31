import { createRoot } from "react-dom/client";
import { Canvas } from "../app/editor";
import { Folder } from "./storage";

document.documentElement.dataset.theme = matchMedia(
  "(prefers-color-scheme: dark)",
).matches
  ? "dark"
  : "light";
const root = createRoot(document.getElementById("root")!);
async function start() {
  try {
    if (location.hash) {
      const session = new URLSearchParams(location.hash.slice(1)).get(
        "session",
      );
      history.replaceState(null, "", "/");
      sessionStorage.removeItem("itholds.session");
      if (session && /^[a-f0-9]{64}$/.test(session))
        sessionStorage.setItem("itholds.session", session);
    }
    const token = sessionStorage.getItem("itholds.session");
    if (!token) throw Error();
    const folder = await Folder.open(token);
    root.render(<Canvas folder={folder} />);
  } catch {
    root.render(
      <main role="alert">
        Cannot open this folder. Check the CLI is running and reopen its launch
        link.
      </main>,
    );
  }
}
void start();
