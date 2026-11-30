import { promises as fs, watch, type FSWatcher } from "node:fs";
import path from "node:path";
import { FileSystemStorage, Vault, WIKILINK, assertSafe, basename, escapeRegExp, maskCode, parseNote, serializeNote, slugify, type FieldValue, type Fields, type Note, type NoteDraft, type Storage } from "@gnote/core";
import { LinkGraph } from "@gnote/graph";
import { SearchEngine } from "@gnote/search";
import { VariableEngine, toPlain, type FlowEdge } from "@gnote/variables";
import { WikiRenderer, type MissingPage, type RenderOptions, type RenderedPage } from "@gnote/render";
import { getCodec, importRows, notesToRows, type ExportOptions, type ImportOptions, type ImportPlanItem } from "@gnote/datasets";
import { fillTemplate, formatDate, parseLocalDate } from "./dates.js";
import { PetalScanner, type PetalScanOptions, type PetalSweepResult } from "./scanner.js";

export { fillTemplate, formatDate, parseLocalDate } from "./dates.js";
export { PetalScanner, type PetalScanOptions, type PetalSweepResult } from "./scanner.js";

/** Per-vault preferences, stored in `.gnote/settings.json`. */
export interface VaultSettings {
  dailyFolder: string;
  /** Moment-style pattern for daily note names. */
  dailyFormat: string;
  /** Template note (id or title) used for new daily notes. */
  dailyTemplate: string;
  templatesFolder: string;
  attachmentsFolder: string;
  /** Default folder for new notes ("" = vault root). */
  newNoteFolder: string;
  /** Bookmarked note ids. */
  bookmarks: string[];
  /** Repo roots (or parent dirs of repos) whose `.petal/` drop dirs feed the vault. */
  petalRoots: string[];
}

export const DEFAULT_SETTINGS: VaultSettings = {
  dailyFolder: "journal",
  dailyFormat: "YYYY-MM-DD",
  dailyTemplate: "",
  templatesFolder: "templates",
  attachmentsFolder: "attachments",
  newNoteFolder: "",
  bookmarks: [],
  petalRoots: [],
};

const SETTINGS_FILE = ".gnote/settings.json";
const ATTACHMENT = /\.[a-z0-9]{1,5}$/i;
const MAX_IMPORT_BYTES = 25 * 1024 * 1024;

export interface FileTree {
  folders: string[];
  notes: { path: string; id: string; title: string }[];
  /** Non-Markdown files (images, PDFs…). */
  files: string[];
}

export interface Connections {
  backlinks: { id: string; title: string; path: string; items: { kind: string; line?: number; context: string }[] }[];
  outgoing: { target: string; kind: string; id?: string; title?: string; file?: string }[];
  /** Notes that mention this note's title or aliases as plain text. */
  mentions: { id: string; title: string; path: string; items: { line: number; context: string }[] }[];
}

export interface WorkspaceOptions {
  render?: RenderOptions;
}

export interface HealthReport {
  notes: number;
  links: number;
  redLinks: { target: string; from: string[] }[];
  orphans: string[];
  variableErrors: { id: string; field?: string; error: string }[];
  duplicateTitles: { title: string; ids: string[] }[];
}

/**
 * Composition root: one vault plus every derived index (graph, search, variables, renderer),
 * kept in sync on every change. CLI, server and tests all go through this.
 */
export class Workspace {
  readonly graph: LinkGraph;
  readonly search: SearchEngine;
  readonly variables: VariableEngine;
  readonly renderer: WikiRenderer;
  settings: VaultSettings = { ...DEFAULT_SETTINGS, bookmarks: [] };
  private watcher?: FSWatcher;
  private watchRetry?: NodeJS.Timeout;
  private listeners = new Set<(changed: string[]) => void>();
  private attachments: string[] = [];
  private folders: string[] = [];

  private constructor(
    readonly vault: Vault,
    readonly root: string | undefined,
    opts: WorkspaceOptions,
  ) {
    this.graph = new LinkGraph({
      notes: () => vault.notes(),
      get: (id) => vault.get(id),
      resolve: (t) => vault.resolve(t),
      isFile: (t) => !!this.resolveFile(t),
    });
    this.variables = new VariableEngine({
      notes: () => vault.notes(),
      get: (id) => vault.get(id),
      resolve: (t) => vault.resolve(t),
      query: (q) => this.search.select(q),
      referrers: (id) => this.graph.referrers(id),
    });
    this.search = new SearchEngine(vault, this.graph, {
      readField: (n, f) => {
        const r = this.variables.value(n.id, f);
        return r.error ? undefined : toPlain(r.value, (id) => vault.get(id)?.title ?? id);
      },
    });
    this.renderer = new WikiRenderer(
      { vault, graph: this.graph, variables: this.variables, query: (q) => this.search.select(q), files: { resolve: (t, from) => this.resolveFile(t, from) } },
      { skipVariables: (n) => this.isTemplate(n), ...opts.render },
    );

    vault.on((e) => {
      this.graph.rebuild();
      this.variables.invalidate();
      if (e.type === "reload") this.search.rebuild();
      else if (e.type === "delete") {
        if (!vault.get(e.note.id)) this.search.remove(e.note.id);
      }
      else this.search.upsert(e.note, e.previous?.id);
      const changed = e.type === "reload" ? [] : [e.note.id];
      for (const l of this.listeners) l(changed);
    });
  }

  static async open(rootOrStorage: string | Storage, opts: WorkspaceOptions = {}): Promise<Workspace> {
    const storage = typeof rootOrStorage === "string" ? new FileSystemStorage(rootOrStorage) : rootOrStorage;
    const root = storage instanceof FileSystemStorage ? storage.root : undefined;
    const ws = new Workspace(await Vault.open(storage), root, opts);
    await ws.loadSettings();
    await ws.refreshFiles(false);
    return ws;
  }

  private emit(changed: string[] = []) {
    for (const l of this.listeners) l(changed);
  }

  private get storage(): Storage {
    return this.vault.storage;
  }

  // ---- settings -------------------------------------------------------------------------

  async loadSettings(): Promise<VaultSettings> {
    let stored: Partial<VaultSettings> = {};
    try {
      if (await this.storage.exists(SETTINGS_FILE)) stored = JSON.parse(await this.storage.read(SETTINGS_FILE));
    } catch {
      // Corrupt settings fall back to defaults rather than blocking the vault.
    }
    const listOf = (v: unknown) => (Array.isArray(v) ? v.map(String) : typeof v === "string" && v ? v.split(",").map((s) => s.trim()).filter(Boolean) : []);
    this.settings = { ...DEFAULT_SETTINGS, ...stored, bookmarks: listOf(stored.bookmarks), petalRoots: listOf(stored.petalRoots) };
    return this.settings;
  }

  async saveSettings(patch: Partial<VaultSettings>): Promise<VaultSettings> {
    const next = { ...this.settings };
    for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof VaultSettings)[]) {
      if (patch[key] === undefined) continue;
      if (key === "bookmarks" || key === "petalRoots") next[key] = (patch[key] ?? []).map(String);
      else next[key] = String(patch[key]).trim().replace(/^\/+|\/+$/g, "");
    }
    this.settings = next;
    await this.storage.write(SETTINGS_FILE, JSON.stringify(next, null, 2) + "\n");
    this.graph.rebuild();
    this.emit();
    return next;
  }

  isTemplate(note: Note): boolean {
    const dir = this.settings.templatesFolder;
    return !!dir && note.path.startsWith(`${dir}/`);
  }

  // ---- files, folders and attachments ---------------------------------------------------

  /** Re-scan non-Markdown files and folders (attachments can change whether a link is "red"). */
  async refreshFiles(notify = true): Promise<void> {
    const before = JSON.stringify([this.attachments, this.folders]);
    if (this.storage.entries) {
      const { files, folders } = await this.storage.entries();
      this.attachments = files.filter((f) => !f.toLowerCase().endsWith(".md"));
      this.folders = folders;
    } else {
      const folders = new Set<string>();
      for (const n of this.vault.notes()) n.path.split("/").slice(0, -1).forEach((_p, i, a) => folders.add(a.slice(0, i + 1).join("/")));
      this.folders = [...folders].sort();
    }
    if (JSON.stringify([this.attachments, this.folders]) !== before) {
      this.graph.rebuild();
      if (notify) this.emit();
    }
  }

  tree(): FileTree {
    return {
      folders: this.folders,
      notes: this.vault.notes().map((n) => ({ path: n.path, id: n.id, title: n.title })).sort((a, b) => a.path.localeCompare(b.path)),
      files: this.attachments,
    };
  }

  /** Resolve an attachment reference the way Obsidian does: relative path, exact path, then shortest matching file name. */
  resolveFile(target: string, fromPath?: string): string | undefined {
    if (!target || !ATTACHMENT.test(target) || /\.md$/i.test(target)) return undefined;
    const t = target.replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
    const files = this.attachments;
    if (fromPath?.includes("/")) {
      const rel = path.posix.normalize(path.posix.join(path.posix.dirname(fromPath), t));
      const hit = files.find((f) => f.toLowerCase() === rel);
      if (hit) return hit;
    }
    const exact = files.find((f) => f.toLowerCase() === t);
    if (exact) return exact;
    const dir = fromPath ? path.posix.dirname(fromPath) : "";
    return files
      .filter((f) => f.toLowerCase().endsWith(`/${t}`))
      .sort((a, b) => Number(path.posix.dirname(b) === dir) - Number(path.posix.dirname(a) === dir) || a.length - b.length)[0];
  }

  async readFile(file: string): Promise<Uint8Array> {
    const safe = this.visiblePath(file);
    if (!this.storage.readBytes) throw new Error("This storage can't read attachments");
    return this.storage.readBytes(safe);
  }

  /** Save an uploaded/pasted attachment and return its vault-relative path. */
  async saveAttachment(name: string, data: Uint8Array, folder = this.settings.attachmentsFolder): Promise<string> {
    if (!this.storage.writeBytes) throw new Error("This storage can't store attachments");
    const clean = name.split(/[\\/]/).pop()!.replace(/[:*?"<>|#^[\]]/g, "-").trim() || "attachment";
    const dir = folder ? `${this.visiblePath(folder)}/` : "";
    const dot = clean.lastIndexOf(".");
    const [stem, ext] = dot > 0 ? [clean.slice(0, dot), clean.slice(dot)] : [clean, ""];
    let file = `${dir}${clean}`;
    for (let i = 1; await this.storage.exists(file); i++) file = `${dir}${stem} ${i}${ext}`;
    await this.storage.writeBytes(file, data);
    await this.refreshFiles();
    return file;
  }

  async createFolder(dir: string): Promise<void> {
    const safe = this.visiblePath(dir);
    if (this.storage.mkdir) await this.storage.mkdir(safe);
    else throw new Error("This storage doesn't support empty folders");
    await this.refreshFiles();
  }

  async deleteFolder(dir: string): Promise<void> {
    if (!this.storage.rmdir) throw new Error("This storage can't remove folders");
    await this.storage.rmdir(this.visiblePath(dir));
    await this.vault.reload();
    await this.refreshFiles();
  }

  /** Move or rename a folder or attachment. Notes inside moved folders keep their ids and links. */
  async movePath(from: string, to: string): Promise<string> {
    const src = this.visiblePath(from);
    const dest = this.visiblePath(to);
    if (src === dest) return dest;
    if (dest.startsWith(`${src}/`)) throw Object.assign(new Error("Can't move a folder into itself"), { statusCode: 400 });
    if (await this.storage.exists(dest)) throw Object.assign(new Error(`Already exists: ${dest}`), { statusCode: 409 });
    const note = this.vault.getByPath(src);
    if (note) {
      if (path.posix.basename(dest) !== path.posix.basename(src)) throw Object.assign(new Error("Rename notes with the rename endpoint"), { statusCode: 400 });
      return (await this.vault.move(note.id, path.posix.dirname(dest) === "." ? "" : path.posix.dirname(dest))).path;
    }
    await this.storage.move(src, dest);
    if (this.folders.includes(src)) await this.vault.reload();
    await this.refreshFiles();
    return dest;
  }

  async deleteFile(file: string): Promise<void> {
    const safe = this.visiblePath(file);
    const note = this.vault.getByPath(safe);
    if (note) return this.vault.delete(note.id);
    await this.storage.remove(safe);
    await this.refreshFiles();
  }

  private visiblePath(p: string): string {
    const safe = assertSafe(p.replace(/^\/+|\/+$/g, ""));
    if (!safe || safe === "." || safe.split("/").some((part) => part.startsWith("."))) throw Object.assign(new Error(`Invalid path: ${p}`), { statusCode: 400 });
    return safe;
  }

  // ---- notes: templates, daily notes, connections ----------------------------------------

  templates(): { id: string; title: string; path: string }[] {
    return this.vault
      .notes()
      .filter((n) => this.isTemplate(n))
      .map((n) => ({ id: n.id, title: n.title, path: n.path }))
      .sort((a, b) => a.title.localeCompare(b.title));
  }

  /** Expand a template note for a new note called `title`. */
  applyTemplate(template: string, vars: { title: string; date?: Date }): { body: string; fields: Fields; tags: string[] } {
    const t = this.note(template);
    if (!t) throw Object.assign(new Error(`Template not found: ${template}`), { statusCode: 404 });
    const v = { title: vars.title, date: vars.date ?? new Date() };
    const fill = (x: FieldValue): FieldValue =>
      typeof x === "string" ? fillTemplate(x, v) : Array.isArray(x) ? x.map(fill) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, y]) => [k, fill(y)])) : x;
    const fields: Fields = {};
    for (const [k, x] of Object.entries(t.fields)) if (!["id", "title", "created", "updated", "aliases", "tags"].includes(k)) fields[k] = fill(x);
    const body = fillTemplate(t.body, v).replace(/^\s*#\s+(.+?)\s*(?:\n|$)/, (m, h) => (h.trim() === t.title.trim() ? "" : m)).replace(/^\n+/, "");
    const tags = Array.isArray(t.fields.tags) ? t.fields.tags.map(String) : typeof t.fields.tags === "string" ? [t.fields.tags] : [];
    return { body, fields, tags };
  }

  /** Create a note, optionally from a template; new notes go to `settings.newNoteFolder` by default. */
  async createNote(draft: NoteDraft & { template?: string }): Promise<Note> {
    const { template, ...rest } = draft;
    const d: NoteDraft = { ...rest, folder: rest.folder ?? (this.settings.newNoteFolder || undefined) };
    if (template) {
      const t = this.applyTemplate(template, { title: d.title });
      d.body = d.body ?? t.body;
      d.fields = { ...t.fields, ...d.fields };
      d.tags = [...new Set([...t.tags, ...(d.tags ?? [])])];
    }
    return this.vault.create(d);
  }

  /** Open (creating if needed) the daily note for a date. */
  async daily(date?: string): Promise<Note> {
    const day = parseLocalDate(date);
    const { dailyFolder: folder, dailyFormat, dailyTemplate } = this.settings;
    const name = formatDate(day, dailyFormat || DEFAULT_SETTINGS.dailyFormat);
    const inFolder = (n: Note) => (folder ? n.path.startsWith(`${folder}/`) : !n.path.includes("/"));
    const existing = this.vault.notes().find((n) => inFolder(n) && (n.title === name || basename(n.path) === name));
    if (existing) return existing;
    const t = dailyTemplate && this.note(dailyTemplate) ? this.applyTemplate(dailyTemplate, { title: name, date: day }) : undefined;
    return this.vault.create({
      title: name,
      id: this.vault.get(name) ? undefined : name,
      folder: folder || undefined,
      body: t?.body ?? "",
      fields: t?.fields,
      tags: t?.tags,
    });
  }

  tags(): { tag: string; count: number }[] {
    const counts = new Map<string, number>();
    for (const n of this.vault.notes()) for (const t of n.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
    return [...counts].map(([tag, count]) => ({ tag, count })).sort((a, b) => a.tag.localeCompare(b.tag));
  }

  /** Backlinks with context, outgoing links and unlinked mentions for one note. */
  connections(id: string): Connections {
    const note = this.vault.get(id);
    if (!note) throw Object.assign(new Error(`Note not found: ${id}`), { statusCode: 404 });
    const groups = new Map<string, Connections["backlinks"][number]>();
    for (const e of this.graph.backlinks(id)) {
      const from = this.vault.get(e.from);
      if (!from || from.id === id) continue;
      const g = groups.get(from.id) ?? { id: from.id, title: from.title, path: from.path, items: [] };
      const context = e.kind === "body" && e.line ? from.body.split("\n")[e.line - 1]?.trim() ?? "" : `${e.kind}: ${JSON.stringify(from.fields[e.kind])}`;
      g.items.push({ kind: e.kind, line: e.line, context });
      groups.set(from.id, g);
    }
    const seen = new Set<string>();
    const outgoing: Connections["outgoing"] = [];
    for (const e of this.graph.outgoing(id)) {
      const key = `${e.to ?? e.target}|${e.kind}`;
      if (seen.has(key) || e.to === id) continue;
      seen.add(key);
      const to = e.to ? this.vault.get(e.to) : undefined;
      outgoing.push({ target: e.target, kind: e.kind, ...(to ? { id: to.id, title: to.title } : {}), ...(!to && this.resolveFile(e.target, note.path) ? { file: this.resolveFile(e.target, note.path) } : {}) });
    }
    const names = [note.title, ...note.aliases].filter((n) => n.trim().length >= 3);
    const mentions: Connections["mentions"] = [];
    if (names.length) {
      const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${names.map(escapeRegExp).join("|")})(?![\\p{L}\\p{N}])`, "iu");
      for (const n of this.vault.notes()) {
        if (n.id === id || groups.has(n.id)) continue;
        const lines = maskCode(n.body).replace(WIKILINK, (m) => " ".repeat(m.length)).split("\n");
        const items = lines.flatMap((l, i) => (re.test(l) ? [{ line: i + 1, context: n.body.split("\n")[i].trim() }] : [])).slice(0, 5);
        if (items.length) mentions.push({ id: n.id, title: n.title, path: n.path, items });
      }
    }
    const byTitle = (a: { title: string }, b: { title: string }) => a.title.localeCompare(b.title);
    return { backlinks: [...groups.values()].sort(byTitle), outgoing, mentions: mentions.sort(byTitle) };
  }

  /** Subscribe to changes (ids of changed notes; empty array means full reload). */
  onChange(fn: (changed: string[]) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Pick up edits made outside GNote (editor, git pull, sync tools). */
  watch(): () => void {
    if (!this.root || this.watcher) return () => this.unwatch();
    const pending = new Set<string>();
    let filesDirty = false;
    let timer: NodeJS.Timeout | undefined;
    // Watchers on network mounts can drop or error; retry instead of crashing.
    const retry = () => {
      this.watcher = undefined;
      clearTimeout(this.watchRetry);
      this.watchRetry = setTimeout(() => this.watch(), 2000);
    };
    try {
      this.watcher = watch(this.root, { recursive: true }, (_event, file) => {
        if (!file) return;
        const rel = file.toString().split(path.sep).join("/");
        if (rel.split("/").some((p) => p.startsWith(".") || p === "node_modules") || rel.endsWith(".tmp")) return;
        if (rel.toLowerCase().endsWith(".md")) pending.add(rel);
        else filesDirty = true;
        clearTimeout(timer);
        timer = setTimeout(async () => {
          const files = [...pending];
          pending.clear();
          for (const f of files) await this.vault.refreshFile(f).catch(() => undefined);
          if (filesDirty || files.length) {
            filesDirty = false;
            await this.refreshFiles().catch(() => undefined);
          }
        }, 75);
      });
      this.watcher.on("error", retry);
    } catch {
      retry();
    }
    return () => this.unwatch();
  }

  unwatch(): void {
    this.watcher?.close();
    this.watcher = undefined;
    clearTimeout(this.watchRetry);
    this.watchRetry = undefined;
  }

  // ---- external file import (desktop "Open with…") --------------------------------------

  /**
   * Import an external Markdown file into the vault and return its note. A file
   * already inside the vault opens in place; a previously imported source reopens
   * its existing copy (`imported_from` provenance), so double-clicking the same
   * file never duplicates notes or clobbers edits made inside GNote.
   */
  async importFile(absPath: string, folder = ""): Promise<Note> {
    const src = path.resolve(absPath);
    if (!/\.(md|markdown)$/i.test(src)) throw Object.assign(new Error(`Not a Markdown file: ${absPath}`), { statusCode: 400 });
    if (this.root) {
      const rel = path.relative(this.root, src);
      if (rel && !rel.startsWith("..") && !path.isAbsolute(rel)) {
        const inside = this.vault.getByPath(rel.split(path.sep).join("/"));
        if (inside) return inside;
      }
    }
    const key = src.replace(/\\/g, "/");
    const reopen = this.vault.notes().find((n) => String(n.fields.imported_from ?? "").toLowerCase() === key.toLowerCase());
    if (reopen) return reopen;
    const st = await fs.stat(src).catch(() => undefined);
    if (!st?.isFile()) throw Object.assign(new Error(`File not found: ${absPath}`), { statusCode: 404 });
    if (st.size > MAX_IMPORT_BYTES) throw Object.assign(new Error(`File too large to import: ${absPath}`), { statusCode: 413 });
    const raw = await fs.readFile(src, "utf8");
    const dir = folder ? `${this.visiblePath(folder)}/` : "";
    const stem = path.basename(src).replace(/\.(md|markdown)$/i, "").replace(/[:*?"<>|#^[\]]/g, "-").trim() || "note";
    let dest = `${dir}${stem}.md`;
    for (let i = 2; await this.storage.exists(dest); i++) dest = `${dir}${stem} ${i}.md`;
    const parsed = parseNote(dest, raw);
    const fields: Fields = { ...parsed.fields, imported_from: key };
    const id = String(fields.id ?? "");
    if (id) {
      const owner = this.vault.get(id);
      if (owner && owner.path !== dest) fields.id = slugify(stem) === id ? `imported-${id}` : `${slugify(stem)}-${id}`;
    }
    await this.storage.write(dest, serializeNote(fields, parsed.body));
    return (await this.vault.refreshFile(dest))!;
  }

  // ---- .petal ingestion ---------------------------------------------------------------

  private petalScanner?: PetalScanner;

  /** The running scanner, if `scan()` was started. */
  get scanner(): PetalScanner | undefined {
    return this.petalScanner;
  }

  /**
   * Start the Active Workspace Scanner: ingest Markdown files dropped into
   * repo `.petal/` dirs as ordinary notes under `petal/<repo>/`, then keep
   * watching for new drops. Roots come from `opts.roots`, falling back to
   * `settings.petalRoots`.
   */
  async scan(opts: Partial<PetalScanOptions> = {}): Promise<PetalSweepResult | undefined> {
    const roots = opts.roots?.length ? opts.roots : this.settings.petalRoots;
    if (!roots.length) return undefined;
    if (!this.petalScanner || opts.roots?.length || opts.destFolder || opts.once) {
      this.petalScanner?.stop();
      this.petalScanner = new PetalScanner(this.storage, this.vault, this.root, { ...opts, roots });
    }
    const r = await this.petalScanner.start();
    if (opts.once) this.petalScanner = undefined;
    return r;
  }

  unscan(): void {
    this.petalScanner?.stop();
    this.petalScanner = undefined;
  }

  page(target: string): RenderedPage | MissingPage {
    return this.renderer.render(target);
  }

  note(target: string): Note | undefined {
    return this.vault.get(target) ?? this.vault.resolve(target);
  }

  /** Variable flow around a note: what it reads, what reads it, and everything downstream. */
  flow(id: string): { upstream: FlowEdge[]; downstream: FlowEdge[]; impact: string[] } {
    return { upstream: this.variables.dependencies(id), downstream: this.variables.dependents(id), impact: this.variables.impact(id) };
  }

  health(): HealthReport {
    const byTitle = new Map<string, string[]>();
    for (const n of this.vault.notes()) {
      const k = n.title.toLowerCase();
      byTitle.set(k, [...(byTitle.get(k) ?? []), n.id]);
    }
    return {
      notes: this.vault.size,
      links: this.vault.notes().reduce((a, n) => a + n.links.length, 0),
      redLinks: this.graph.redLinks(),
      orphans: this.graph.orphans(),
      variableErrors: this.variables.check(),
      duplicateTitles: [...byTitle.entries()].filter(([, ids]) => ids.length > 1).map(([, ids]) => ({ title: this.vault.get(ids[0])!.title, ids })),
    };
  }

  async importDataset(text: string, format: string, opts: ImportOptions = {}): Promise<ImportPlanItem[]> {
    return importRows(this.vault, getCodec(format).parse(text), opts);
  }

  /** Export notes matching a query; computed fields are exported as their current values by default. */
  exportDataset(query: string, format: string, opts: ExportOptions & { raw?: boolean } = {}): string {
    const notes = this.search.select(query);
    const readFields = opts.raw ? undefined : (n: Note): Fields => this.variables.resolvedFields(n.id);
    return getCodec(format).stringify(notesToRows(notes, { readFields, ...opts }), { columns: opts.columns });
  }
}
