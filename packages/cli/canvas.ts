import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, openSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import { dirname, join, resolve, sep } from "node:path";
import { proposals } from "./proposals";
import { limit, MapError, openVault } from "./vault";

const mime = {
  "index.html": "text/html; charset=utf-8",
  "app.js": "text/javascript",
  "app.css": "text/css",
};

// Snapshot the trusted distribution once. A request never becomes a filesystem path.
function assets(vault: string) {
  const override = process.env.ITHOLDS_CANVAS_DIR;
  const dir = resolve(override || join(dirname(realpathSync.native(process.argv[1])), "canvas"));
  const root = realpathSync.native(dir);
  if (root === vault || root.startsWith(vault + sep) || vault.startsWith(root + sep) ||
      !lstatSync(dir).isDirectory()) throw Error();
  const key = (s: { dev: bigint; ino: bigint }) => s.dev + ":" + s.ino;
  const entries = new Set(readdirSync(vault).map(name => key(lstatSync(join(vault, name), { bigint: true }))));
  const files = new Map<string, { type: string; bytes: Buffer }>();
  for (const [name, type] of Object.entries(mime)) {
    const path = join(root, name);
    const stat = lstatSync(path, { bigint: true });
    if (!stat.isFile() || realpathSync.native(path) !== path) throw Error();
    // pnpm and Bun hard-link installed files from their package store. Accept
    // that for the packaged bundle only, never for an override, and never for
    // a file that is also an entry of the notes folder.
    if (stat.nlink !== 1n && (override || entries.has(key(stat)))) throw Error();
    const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const before = fstatSync(fd, { bigint: true });
      if (key(before) !== key(stat) || !before.isFile()) throw Error();
      const bytes = readFileSync(fd);
      const after = fstatSync(fd, { bigint: true });
      if (bytes.length !== Number(after.size) || after.size !== before.size ||
          after.mtimeNs !== before.mtimeNs) throw Error();
      files.set("/" + name, { type, bytes });
    } finally { closeSync(fd); }
  }
  return files;
}

async function body(req: IncomingMessage) {
  if (req.headers["content-type"]?.split(";")[0].trim().toLowerCase() !== "application/json")
    throw new MapError(415, "Expected JSON.");
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new MapError(413, "Request too large.");
    chunks.push(chunk);
  }
  try { return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks))); }
  catch { throw new MapError(400, "Invalid JSON."); }
}

function browse(url: string) {
  const command = process.platform === "darwin" ? "open" :
    process.platform === "win32" ? "rundll32.exe" : "xdg-open";
  const child = spawn(command, process.platform === "win32" ? ["url.dll,FileProtocolHandler", url] : [url],
    { stdio: "ignore", detached: true });
  child.on("error", () => console.error("Open the printed URL in your browser."));
  child.unref();
}

export function canvas(folder: string, noOpen: boolean) {
  const vault = (() => {
    try { return openVault(folder); }
    catch { throw Error("Expected an accessible notes folder without a symlink."); }
  })();
  let files: ReturnType<typeof assets>;
  try { vault.get(); }
  catch {
    vault.close();
    throw Error("Cannot read map. Check Markdown, links on disk, and any .itholds-canvas recovery folder.");
  }
  try { files = assets(vault.canonical); }
  catch {
    vault.close();
    throw Error("Missing or unsafe canvas bundle. Set ITHOLDS_CANVAS_DIR to a separate trusted build folder.");
  }
  const review = proposals(vault.canonical, () => vault.get().revision);
  const token = randomBytes(32).toString("hex");
  let host: string;
  const server = createServer({ requestTimeout: 15000, headersTimeout: 10000 }, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.setHeader("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; worker-src 'none'");
    function json(status: number, data: unknown) {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(data));
    }
    const { origin, authorization } = req.headers;
    if (req.headers.host !== host || ((origin !== undefined || req.method !== "GET") && origin !== "http://" + host))
      return json(403, { error: "Forbidden." });
    const routes = ["/api/map", "/api/proposals", "/api/proposals/decision"];
    if (!routes.includes(req.url!)) {
      const asset = files.get(req.url === "/" ? "/index.html" : req.url!);
      if (!asset || req.method !== "GET") return json(404, { error: "Not found." });
      res.writeHead(200, { "Content-Type": asset.type });
      res.end(asset.bytes);
      return;
    }
    if (authorization !== "Bearer " + token) return json(403, { error: "Forbidden." });
    try {
      if (req.url === "/api/map") {
        if (req.method === "GET") return json(200, vault.get());
        if (req.method === "PUT") return json(200, vault.put(await body(req)));
      } else if (req.method === "POST") {
        const input = await body(req);
        return json(200, req.url === "/api/proposals" ? review.start(input) : review.decide(input));
      }
      json(405, { error: "Unsupported method." });
    } catch (error) {
      if (error instanceof MapError) json(error.status, { error: error.message });
      else json(500, { error: "Map unavailable. Check the folder and any .itholds-canvas recovery files." });
    }
  });
  function stop() {
    server.close();
    server.closeAllConnections();
  }
  server.once("close", () => {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
    vault.close();
  });
  server.on("error", () => {
    console.error("itholds: Canvas server unavailable.");
    process.exitCode = 2;
    stop();
  });
  server.listen(0, "127.0.0.1", () => {
    const address = server.address();
    if (!address || typeof address === "string") return stop();
    host = "127.0.0.1:" + address.port;
    const url = "http://" + host + "/#session=" + token;
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    console.log(url);
    if (!noOpen) browse(url);
  });
}
