import type { ChildProcess, SpawnOptions } from "node:child_process";

// Node APIs are injected so the plugin loads without them and tests can drive real or fake processes.
export type Host = {
  spawn: (command: string, args: string[], options: SpawnOptions) => ChildProcess;
  realpath: (path: string) => string;
  open: (url: string) => void;
};

export const defaultCli = "itholds";
const urlPattern = /^http:\/\/127\.0\.0\.1:\d{1,5}\/#session=[0-9a-f]{64}$/;
const startLimit = 15000;

export const guidance = {
  missing: "Itholds CLI not found. Install @itholds/cli 0.2.0 or later, or set its full path in Itholds settings.",
  denied: "The Itholds CLI path is not executable. Check the full path in Itholds settings.",
  old: "This Itholds CLI has no canvas command. Install @itholds/cli 0.2.0 or later.",
  node: "The Itholds CLI could not find Node. Start Obsidian with Node 20+ on PATH.",
  slow: "The local canvas did not start in time.",
  setting: "Set the CLI to itholds or an absolute path to the executable without arguments.",
  folder: "Choose a visible folder inside this vault.",
};

// Accept the bare command name or one absolute executable path. Nothing is ever passed to a shell.
export function cliCommand(setting: string) {
  const value = setting.trim() || defaultCli;
  if (/[\x00-\x1f\x7f]/.test(value)) throw Error(guidance.setting);
  if (value === defaultCli || value.startsWith("/") || /^[A-Za-z]:[\\/]/.test(value)) return value;
  throw Error(guidance.setting);
}

// Map a vault folder to an absolute path, refusing hidden folders and anything outside the vault.
export function folderPath(vault: string, folder: string, realpath: Host["realpath"]) {
  const parts = folder === "/" ? [] : folder.split("/");
  if (parts.some(part => !part || part === "." || part === ".." || part.startsWith(".") || part.includes("\\")))
    throw Error(guidance.folder);
  const root = realpath(vault);
  const separator = root.includes("\\") && !root.includes("/") ? "\\" : "/";
  const target = [root.replace(/[\\/]+$/, ""), ...parts].join(separator);
  let real: string;
  try { real = realpath(target); }
  catch { throw Error(guidance.folder); }
  // A symlinked folder may point elsewhere. The CLI refuses symlinks too, but say so here first.
  if (real !== target) throw Error("Folders reached through a symlink are unsupported. " + guidance.folder);
  return target;
}

export function startError(error: NodeJS.ErrnoException) {
  if (error.code === "ENOENT") return guidance.missing;
  if (error.code === "EACCES" || error.code === "EISDIR") return guidance.denied;
  return "Could not start the Itholds CLI.";
}

// Turn the CLI's stderr into one short line of guidance.
export function exitError(stderr: string) {
  // Arguments are fixed, so usage errors come from a CLI that predates the canvas.
  if (/^itholds: (Usage\b|Unknown option '--no-open')/m.test(stderr)) return guidance.old;
  if (/env: .*node.*: No such file|node: (command )?not found/i.test(stderr)) return guidance.node;
  const line = stderr.split("\n").map(text => text.trim()).find(text => text.startsWith("itholds: "));
  return line ? line.slice(0, 300) : "The local canvas stopped before it opened.";
}

type Session = { child: ChildProcess; url?: string };

export class Canvases {
  private sessions = new Map<string, Session>();

  constructor(private host: Host, private notify: (message: string) => void) {}

  running(folder: string) { return this.sessions.has(folder); }
  get count() { return this.sessions.size; }

  // Resolve once the browser opens, or reject with guidance. A second request reuses the session.
  open(cli: string, folder: string) {
    const existing = this.sessions.get(folder);
    if (existing?.url) {
      this.host.open(existing.url);
      return Promise.resolve("reopened" as const);
    }
    if (existing) return Promise.reject(Error("The local canvas is still starting."));
    return new Promise<"started">((resolve, reject) => {
      let stderr = "", stdout = "", settled = false;
      const child = this.host.spawn(cli, ["canvas", folder, "--no-open"], {
        shell: false, windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
      });
      const session: Session = { child };
      this.sessions.set(folder, session);
      const fail = (message: string) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(Error(message));
      };
      const timer = setTimeout(() => {
        child.kill();
        fail(guidance.slow);
      }, startLimit);
      child.stderr!.setEncoding("utf8");
      child.stderr!.on("data", (text: string) => { if (stderr.length < 4096) stderr += text; });
      child.stdout!.setEncoding("utf8");
      child.stdout!.on("data", (text: string) => {
        if (settled) return;
        stdout += text;
        const newline = stdout.indexOf("\n");
        if (newline < 0) {
          if (stdout.length > 512) { child.kill(); fail("Unexpected output from the Itholds CLI."); }
          return;
        }
        const line = stdout.slice(0, newline).trim();
        stdout = "";
        if (!urlPattern.test(line)) { child.kill(); return fail("Unexpected output from the Itholds CLI."); }
        session.url = line;
        settled = true;
        clearTimeout(timer);
        this.host.open(line);
        resolve("started");
      });
      child.on("error", error => {
        if (this.sessions.get(folder) === session) this.sessions.delete(folder);
        fail(startError(error));
      });
      child.on("close", code => {
        if (this.sessions.get(folder) === session) this.sessions.delete(folder);
        if (!session.url) return fail(exitError(stderr));
        if (code && !child.killed) this.notify("The local canvas stopped. " + exitError(stderr));
      });
    });
  }

  stop(folder?: string) {
    for (const [key, { child }] of this.sessions) {
      if (folder !== undefined && key !== folder) continue;
      child.kill();
      this.sessions.delete(key);
    }
  }
}
