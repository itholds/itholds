import { FileSystemAdapter, FuzzySuggestModal, ItemView, MarkdownView, Modal, Notice, Platform, Plugin,
  PluginSettingTab, Setting, TFile, TFolder, WorkspaceLeaf, type App, type TAbstractFile } from "obsidian";
import { reviewWarning, stateMeanings } from "itholds-engine/report";
import { Canvases, cliCommand, defaultCli, folderPath, type Host } from "./launch";
import { NoteIndex, type Report } from "./model";
import { copy, explain, relationship, states } from "./wording";

const viewType = "itholds-claims";

export default class ItholdsPlugin extends Plugin {
  settings = { cli: "" };
  private canvases?: Canvases;

  async onload() {
    this.registerView(viewType, leaf => new ClaimsView(leaf));
    this.addCommand({
      id: "open-claims",
      name: "Open claims",
      callback: async () => {
        const { workspace } = this.app;
        const existing = workspace.getLeavesOfType(viewType)[0];
        const leaf = existing ?? workspace.getRightLeaf(false);
        if (!leaf) return;
        if (!existing) await leaf.setViewState({ type: viewType });
        await workspace.revealLeaf(leaf);
      },
    });
    this.addCommand({
      id: "open-local-canvas",
      name: "Open folder in local canvas",
      callback: () => new FolderModal(this.app, folder => void this.openCanvas(folder)).open(),
    });
    this.addCommand({
      id: "stop-local-canvas",
      name: "Stop local canvas",
      checkCallback: checking => {
        if (!this.canvases?.count) return false;
        if (!checking) new StopModal(this.app, () => this.canvases?.stop()).open();
        return true;
      },
    });
    this.registerEvent(this.app.workspace.on("file-menu", (menu, file) => {
      if (!(file instanceof TFolder) || hidden(file.path)) return;
      menu.addItem(item => item.setTitle("Open in local canvas").setIcon("network")
        .onClick(() => void this.openCanvas(file)));
    }));
    this.addSettingTab(new Settings(this));
    // Closing or reloading the window expires every canvas session this plugin started.
    this.register(() => this.canvases?.stop());
    this.registerDomEvent(window, "beforeunload", () => this.canvases?.stop());
    Object.assign(this.settings, await this.loadData());
  }

  private async openCanvas(folder: TFolder) {
    const { adapter } = this.app.vault;
    if (!Platform.isDesktopApp || !(adapter instanceof FileSystemAdapter))
      return void new Notice("The local canvas needs Obsidian desktop with a vault on disk.");
    try {
      const host = nodeHost();
      const cli = cliCommand(this.settings.cli);
      const path = folderPath(adapter.getBasePath(), folder.path, host.realpath);
      this.canvases ??= new Canvases(host, message => new Notice(message, 10000));
      if (!this.canvases.running(path)) await this.saveOpenNotes(folder);
      const result = await this.canvases.open(cli, path);
      new Notice(result === "started"
        ? "Local canvas opened in your browser. Avoid editing its notes here until you stop it."
        : "Local canvas reopened in your browser.", 8000);
    } catch (error) {
      new Notice(error instanceof Error ? error.message : String(error), 10000);
    }
  }

  // Write pending editor changes so the canvas starts from what is on screen.
  private async saveOpenNotes(folder: TFolder) {
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const { view } = leaf;
      if (view instanceof MarkdownView && view.file?.parent === folder) await view.save();
    }
  }
}

function nodeHost(): Host {
  // Load Node only for an explicit desktop action so the plugin itself starts without it.
  const { spawn } = require("child_process") as typeof import("node:child_process");
  const { realpathSync } = require("fs") as typeof import("node:fs");
  return { spawn, realpath: path => realpathSync.native(path), open: url => void window.open(url) };
}

const hidden = (path: string) => path.split("/").some(part => part.startsWith("."));

class FolderModal extends FuzzySuggestModal<TFolder> {
  constructor(app: App, private choose: (folder: TFolder) => void) {
    super(app);
    this.setPlaceholder("Choose a notes folder for the local canvas");
  }
  getItems() {
    return this.app.vault.getAllLoadedFiles()
      .filter((file): file is TFolder => file instanceof TFolder && !hidden(file.path));
  }
  getItemText(folder: TFolder) { return folder.isRoot() ? "/ (vault root)" : folder.path; }
  onChooseItem(folder: TFolder) { this.choose(folder); }
}

class StopModal extends Modal {
  constructor(app: App, private stop: () => void) { super(app); }
  onOpen() {
    this.titleEl.setText("Stop local canvas?");
    this.contentEl.createEl("p", {
      text: "Open canvas tabs can no longer save. Wait for Saved to folder or choose Export draft first.",
    });
    new Setting(this.contentEl)
      .addButton(button => button.setButtonText("Cancel").onClick(() => this.close()))
      .addButton(button => button.setButtonText("Stop").setWarning().onClick(() => {
        this.stop();
        this.close();
        new Notice("Local canvas stopped.");
      }));
  }
  onClose() { this.contentEl.empty(); }
}

class Settings extends PluginSettingTab {
  constructor(private plugin: ItholdsPlugin) { super(plugin.app, plugin); }
  display() {
    this.containerEl.empty();
    new Setting(this.containerEl)
      .setName("Itholds CLI")
      .setDesc("Leave empty to find itholds on PATH, or enter the absolute path to the installed executable. Itholds runs it without a shell only when you open a canvas.")
      .addText(text => text.setPlaceholder(defaultCli).setValue(this.plugin.settings.cli).onChange(async value => {
        this.plugin.settings.cli = value.trim();
        await this.plugin.saveData(this.plugin.settings);
      }));
  }
}

class ClaimsView extends ItemView {
  private index = new NoteIndex();
  private revision = 0;
  private timer?: number;
  private report?: Report;
  private previewId?: string;
  private status!: HTMLElement;
  private body!: HTMLElement;

  constructor(leaf: WorkspaceLeaf) {
    super(leaf);
    this.icon = "network";
  }

  getViewType() { return viewType; }
  getDisplayText() { return "Itholds"; }

  async onOpen() {
    const { vault, workspace } = this.app;
    this.contentEl.addClass("itholds");
    this.status = this.contentEl.createDiv({ attr: { role: "status" } });
    this.body = this.contentEl.createDiv();
    const changed = (file: TAbstractFile, oldPath?: string) => {
      if (file instanceof TFile) {
        if (file.extension !== "md" && !oldPath?.endsWith(".md")) return;
        if (oldPath) this.index.invalidate(oldPath);
        this.index.invalidate(file.path);
      } else this.index.invalidate();
      this.schedule();
    };
    this.registerEvent(vault.on("create", changed));
    this.registerEvent(vault.on("modify", changed));
    this.registerEvent(vault.on("delete", changed));
    this.registerEvent(vault.on("rename", changed));
    this.registerEvent(workspace.on("file-open", () => {
      if (this.report) this.render(this.report);
    }));
    this.register(() => {
      this.revision++;
      this.index.invalidate();
      window.clearTimeout(this.timer);
    });
    await this.refresh();
  }

  private schedule() {
    this.revision++;
    this.report = undefined;
    this.body.empty();
    this.status.setText("Checking…");
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.refresh(), 350);
  }

  private async refresh() {
    const revision = ++this.revision;
    this.status.setText("Checking…");
    try {
      const { vault } = this.app;
      const files = new Map(vault.getMarkdownFiles().map(file => [file.path, file]));
      const report = await this.index.scan([...files.keys()], path => vault.cachedRead(files.get(path)!));
      if (!report || revision !== this.revision) return;
      this.report = report;
      this.status.empty();
      this.render(report);
    } catch (error) {
      if (revision !== this.revision) return;
      this.report = undefined;
      this.status.setText("Check unavailable");
      this.body.empty();
      this.body.createEl("p", { text: error instanceof Error ? error.message : String(error) });
      this.body.createEl("button", { text: "Retry" }).onclick = () => {
        this.index.invalidate();
        this.schedule();
      };
    }
  }

  private render(report: Report) {
    this.body.empty();
    const file = this.app.workspace.getActiveFile();
    const current = file && report.current(file.path);
    const link = (parent: HTMLElement, id: string, detail?: string) => {
      const page = report.pages.get(id);
      if (!page) {
        parent.createDiv({ text: copy.absent(id), cls: "itholds-missing" });
        return;
      }
      const button = parent.createEl("button", {
        cls: "itholds-link", attr: { title: page.path },
      });
      button.createSpan({ text: `${page.title} · ${id}` });
      if (detail) button.createSpan({ cls: "itholds-detail", text: detail });
      button.onclick = async () => {
        const target = this.app.vault.getFileByPath(page.path);
        if (target) await this.app.workspace.getLeaf(false).openFile(target);
      };
    };

    const warnMissing = (parent: HTMLElement, refs: Report["references"]) => {
      if (!refs.length) return;
      parent.createEl("h4", { text: `${copy.missing} · ${refs.length}` });
      for (const ref of refs) link(parent, ref.claimId, `${ref.path} → ${copy.absent(ref.missingId)}`);
    };

    if (current?.id !== this.previewId) this.previewId = undefined;
    if (current) {
      const { id, claim, finding, missing } = current;
      this.body.createDiv({ cls: "itholds-id", text: id });
      this.body.createEl("h2", { text: claim });
      verdict(this.body, finding.state);
      const { reason, groups } = explain(finding);
      if (reason) this.body.createEl("p", { text: reason });
      const shown = new Set(groups.flatMap(group => group.ids));
      for (const item of current.review) if (item.to) shown.add(item.to);
      const extra = missing.filter(target => !shown.has(target));
      if (extra.length) groups.push({ label: copy.missing, ids: extra });
      for (const group of groups) {
        this.body.createDiv({ cls: "itholds-label", text: group.label });
        for (const target of group.ids) link(this.body, target);
      }

      if (current.review.length) {
        const section = this.body.createDiv({ cls: "itholds-review" });
        section.createEl("strong", { text: copy.review });
        for (const item of current.review) {
          if (item.linkIndex === undefined) {
            section.createDiv({ text: copy.thisClaim });
          } else {
            const edge = report.pages.get(id)!.links[item.linkIndex];
            const row = section.createDiv({ cls: "itholds-edge" });
            row.createSpan({ text: relationship(edge) });
            link(row, edge.to);
          }
        }
        section.createDiv({ cls: "itholds-hint", text: copy.clear });
      }

      const preview = this.body.createEl("details");
      preview.createEl("summary", { text: "What changes without this claim?" });
      preview.ontoggle = () => {
        this.previewId = preview.open ? id : undefined;
        if (!preview.open || preview.childElementCount > 1) return;
        const changes = current.preview();
        preview.createEl("p", { text: changes.length ? "Preview only. No notes are edited." : "No other claims change state." });
        warnMissing(preview, current.previewReferences());
        for (const change of changes) {
          const row = preview.createDiv({ cls: "itholds-row" });
          link(row, change.id);
          verdict(row, change.from);
          row.createSpan({ text: " → " });
          verdict(row, change.to);
        }
      };
      preview.open = this.previewId === id;
    } else {
      this.body.createEl("p", { text: file ? "This note isn't a claim." : "Open a claim to see its check." });
    }

    this.body.createEl("h3", { text: copy.vault });
    warnMissing(this.body, report.references);
    this.body.createEl("h4", { text: copy.pending(report.unreviewed.length) });
    if (report.unreviewed.length) this.body.createEl("p", { text: reviewWarning });
    for (const { id, linkIndex } of report.unreviewed) {
      const source = report.pages.get(id)!;
      const edge = linkIndex === undefined ? undefined : source.links[linkIndex];
      const detail = edge ? copy.edge(relationship(edge), report.pages.has(edge.to) ? edge.to : copy.absent(edge.to)) : copy.claim;
      link(this.body, id, detail);
    }
    this.body.createEl("h4", { text: copy.issues(report.summary.length) });
    if (!report.summary.length)
      this.body.createEl("p", { text: report.pages.size ? copy.empty : "No claims found." });
    for (const id of report.summary) {
      const row = this.body.createDiv({ cls: "itholds-row" });
      link(row, id);
      verdict(row, report.claims[id].state);
    }
  }
}

function verdict(parent: HTMLElement, state: keyof typeof states) {
  const { shape, symbol, label } = states[state];
  const badge = parent.createSpan({ cls: "itholds-state", attr: { title: stateMeanings[state] } });
  const icon = badge.createSpan({ cls: `itholds-icon itholds-${shape}`, attr: { "aria-hidden": "true" } });
  icon.createSpan({ text: symbol });
  badge.createSpan({ text: label });
}
