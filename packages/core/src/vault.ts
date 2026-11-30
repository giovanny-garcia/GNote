import { createHash } from "node:crypto";
import { WIKILINK, parseNote, serializeNote } from "./parser.js";
import type { Storage } from "./storage.js";
import { basename, normalizeKey, slugify, timestampId } from "./text.js";
import type { FieldValue, Fields, Note, NoteDraft } from "./types.js";

export type VaultEvent =
  | { type: "upsert"; note: Note; previous?: Note }
  | { type: "delete"; note: Note }
  | { type: "reload" };

export interface RenameOptions {
  /** Keep the old title as an alias so old references still resolve (Wikipedia-style redirect). Default true. */
  keepAlias?: boolean;
  /** Rewrite `[[Old]]` references in other notes. Default true. */
  updateLinks?: boolean;
  /** Rename the file to match the new title. Default true. */
  moveFile?: boolean;
}

export interface ResolveResult {
  note: Note;
  /** How the reference matched: `id`, `title`, `alias`, `file`. */
  via: "id" | "title" | "alias" | "file";
}

/**
 * In-memory index of every note in a Storage, with name resolution and safe
 * mutations (create / update / rename / delete) that keep cross-references intact.
 */
export class Vault {
  private byId = new Map<string, Note>();
  private byPath = new Map<string, Note>();
  private names = new Map<string, ResolveResult[]>();
  private listeners = new Set<(e: VaultEvent) => void>();

  private constructor(readonly storage: Storage) {}

  static async open(storage: Storage): Promise<Vault> {
    const v = new Vault(storage);
    await v.reload();
    return v;
  }

  on(listener: (e: VaultEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(e: VaultEvent) {
    for (const l of this.listeners) l(e);
  }

  async reload(): Promise<void> {
    this.byId.clear();
    this.byPath.clear();
    const files = await this.storage.list();
    const raws = await Promise.all(files.map((f) => this.storage.read(f).catch(() => undefined)));
    files.forEach((f, i) => raws[i] !== undefined && this.index(parseNote(f, raws[i]!)));
    this.rebuildNames();
    this.emit({ type: "reload" });
  }

  /** Content hash per indexed file — lets refreshFile pair a delete+create as a rename. */
  private fileHashes = new Map<string, string>();
  /** hash → {id, path, at}: notes whose file vanished recently, kept briefly for rename pairing. */
  private tombstones = new Map<string, { id: string; path: string; at: number }>();

  /** Re-read a single file (e.g. after an external edit). Returns the note, or undefined if it was removed. */
  async refreshFile(file: string): Promise<Note | undefined> {
    const previous = this.byPath.get(file);
    const raw = await this.storage.read(file).catch(() => undefined);
    if (raw === undefined) {
      if (previous) {
        const h = this.fileHashes.get(file);
        this.fileHashes.delete(file);
        // Tombstone: if the same content reappears at a new path, it was a
        // rename — restore the old id so open tabs and links survive.
        if (h) {
          this.tombstones.set(h, { id: previous.id, path: file, at: Date.now() });
          if (this.tombstones.size > 500)
            for (const [k, t] of this.tombstones) if (Date.now() - t.at > 10 * 60 * 1000) this.tombstones.delete(k);
        }
        this.unindex(previous);
        this.rebuildNames();
        this.emit({ type: "delete", note: previous });
      }
      return undefined;
    }
    const h = createHash("sha256").update(raw).digest("hex");
    let note = parseNote(file, raw);
    if (!previous) {
      const tomb = this.tombstones.get(h);
      if (tomb && tomb.path !== file && !note.fields.id && !this.byId.has(tomb.id)) {
        const fields: Fields = { ...note.fields, id: tomb.id };
        const stamped = serializeNote(fields, note.body);
        await this.storage.write(file, stamped);
        note = parseNote(file, stamped);
      }
      this.tombstones.delete(h);
    }
    this.fileHashes.set(file, h);
    if (previous) this.unindex(previous);
    this.index(note);
    this.rebuildNames();
    this.emit({ type: "upsert", note, previous });
    return note;
  }

  private index(note: Note) {
    let n = note;
    if (this.byId.has(n.id)) {
      // Duplicate ids: fall back to path-derived id so both notes stay addressable.
      n = { ...n, id: n.path.replace(/\.md$/i, "") };
    }
    this.byId.set(n.id, n);
    this.byPath.set(n.path, n);
  }

  private unindex(note: Note) {
    this.byId.delete(note.id);
    this.byPath.delete(note.path);
  }

  private rebuildNames() {
    this.names.clear();
    const add = (key: string, r: ResolveResult) => {
      const k = normalizeKey(key);
      if (!k) return;
      const list = this.names.get(k) ?? [];
      list.push(r);
      this.names.set(k, list);
    };
    const rank = { id: 0, title: 1, alias: 2, file: 3 } as const;
    for (const note of this.byId.values()) {
      add(note.id, { note, via: "id" });
      add(note.title, { note, via: "title" });
      for (const a of note.aliases) add(a, { note, via: "alias" });
      add(basename(note.path), { note, via: "file" });
      add(note.path, { note, via: "file" });
    }
    for (const list of this.names.values()) list.sort((a, b) => rank[a.via] - rank[b.via]);
  }

  notes(): Note[] {
    return [...this.byId.values()];
  }

  get size(): number {
    return this.byId.size;
  }

  get(id: string): Note | undefined {
    return this.byId.get(id);
  }

  getByPath(file: string): Note | undefined {
    return this.byPath.get(file);
  }

  /** Resolve a wikilink target by id, title, alias, or file name (case/spacing-insensitive). */
  resolve(target: string): Note | undefined {
    return this.resolveDetailed(target)?.note;
  }

  resolveDetailed(target: string): ResolveResult | undefined {
    if (this.byId.has(target)) return { note: this.byId.get(target)!, via: "id" };
    return this.names.get(normalizeKey(target))?.[0];
  }

  /** All notes sharing a name: used for disambiguation pages. */
  candidates(target: string): ResolveResult[] {
    const seen = new Set<string>();
    return (this.names.get(normalizeKey(target)) ?? []).filter((r) => !seen.has(r.note.id) && seen.add(r.note.id));
  }

  private async uniquePath(folder: string | undefined, title: string): Promise<string> {
    const dir = folder ? folder.replace(/^\/+|\/+$/g, "") + "/" : "";
    const base = slugify(title);
    let candidate = `${dir}${base}.md`;
    for (let i = 2; this.byPath.has(candidate) || (await this.storage.exists(candidate)); i++) {
      candidate = `${dir}${base}-${i}.md`;
    }
    return candidate;
  }

  private uniqueId(preferred?: string): string {
    if (preferred && !this.byId.has(preferred)) return preferred;
    let id = timestampId();
    for (let i = 1; this.byId.has(id); i++) id = `${timestampId()}-${i}`;
    return id;
  }

  async create(draft: NoteDraft): Promise<Note> {
    const title = draft.title.trim();
    if (!title) throw new Error("A note needs a title");
    const now = new Date().toISOString();
    const fields: Fields = {
      id: this.uniqueId(draft.id),
      title,
      ...(draft.aliases?.length ? { aliases: draft.aliases } : {}),
      ...(draft.tags?.length ? { tags: draft.tags } : {}),
      created: now,
      ...(draft.fields ?? {}),
    };
    const file = await this.uniquePath(draft.folder, title);
    await this.storage.write(file, serializeNote(fields, draft.body ?? ""));
    return (await this.refreshFile(file))!;
  }

  /** Replace the full file contents of a note. */
  async writeRaw(id: string, raw: string): Promise<Note> {
    const note = this.mustGet(id);
    await this.storage.write(note.path, raw);
    return (await this.refreshFile(note.path))!;
  }

  /** Merge fields and/or replace the body. `null` field values delete the field. */
  async update(id: string, patch: { fields?: Record<string, FieldValue | undefined>; body?: string }): Promise<Note> {
    const note = this.mustGet(id);
    const fields: Fields = { ...note.fields };
    for (const [k, v] of Object.entries(patch.fields ?? {})) {
      if (v === undefined || v === null) delete fields[k];
      else fields[k] = v;
    }
    fields.updated = new Date().toISOString();
    return this.writeRaw(id, serializeNote(fields, patch.body ?? note.body));
  }

  async delete(id: string): Promise<void> {
    const note = this.mustGet(id);
    await this.storage.remove(note.path);
    await this.refreshFile(note.path);
  }

  /** Move a note into another folder, keeping its file name, id and links. */
  async move(id: string, folder: string): Promise<Note> {
    const note = this.mustGet(id);
    const dir = folder.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
    const name = note.path.split("/").pop()!;
    const prefix = dir ? `${dir}/` : "";
    let target = `${prefix}${name}`;
    if (target === note.path) return note;
    for (let i = 2; this.byPath.has(target) || (await this.storage.exists(target)); i++) target = `${prefix}${basename(name)}-${i}.md`;
    await this.storage.move(note.path, target);
    this.unindex(note);
    const moved = parseNote(target, note.raw);
    this.index(moved);
    this.rebuildNames();
    this.emit({ type: "upsert", note: this.byPath.get(target)!, previous: note });
    return this.byPath.get(target)!;
  }

  /** Notes whose links resolve to `id`. */
  referrers(id: string): Note[] {
    return this.notes().filter((n) => n.id !== id && n.links.some((l) => l.target && this.resolve(l.target)?.id === id));
  }

  async rename(id: string, newTitle: string, opts: RenameOptions = {}): Promise<Note> {
    const { keepAlias = true, updateLinks = true, moveFile = true } = opts;
    const note = this.mustGet(id);
    const oldTitle = note.title;
    const title = newTitle.trim();
    if (!title || title === oldTitle) return note;

    const referrers = updateLinks ? this.referrers(id) : [];

    const aliases = new Set(note.aliases.filter((a) => normalizeKey(a) !== normalizeKey(title)));
    if (keepAlias) aliases.add(oldTitle);
    const fields: Fields = { ...note.fields, id: note.id, title, updated: new Date().toISOString() };
    if (aliases.size) fields.aliases = [...aliases];
    else delete fields.aliases;

    let file = note.path;
    if (moveFile) {
      const folder = note.path.includes("/") ? note.path.slice(0, note.path.lastIndexOf("/")) : undefined;
      const target = await this.uniquePath(folder, title);
      if (slugify(basename(note.path)) !== slugify(title)) {
        await this.storage.move(note.path, target);
        file = target;
        this.unindex(note);
      }
    }
    await this.storage.write(file, serializeNote(fields, note.body));
    const renamed = (await this.refreshFile(file))!;
    if (file !== note.path) this.emit({ type: "delete", note });

    for (const ref of referrers) {
      const rewrite = (s: string) =>
        s.replace(WIKILINK, (whole, bang, target, section, label) => {
          if (!target.trim() || this.resolveAgainst(target, note) === false) return whole;
          return `${bang}[[${title}${section !== undefined ? `#${section}` : ""}${label !== undefined ? `|${label}` : ""}]]`;
        });
      const body = rewriteOutsideCode(ref.body, rewrite);
      const refFields = rewriteFieldValues(ref.fields, rewrite);
      if (body !== ref.body || JSON.stringify(refFields) !== JSON.stringify(ref.fields)) {
        await this.storage.write(ref.path, serializeNote(refFields, body));
        await this.refreshFile(ref.path);
      }
    }
    return this.get(renamed.id) ?? renamed;
  }

  /** Whether `target` referred to `note` before it was renamed. */
  private resolveAgainst(target: string, note: Note): boolean {
    const k = normalizeKey(target);
    return (
      k === normalizeKey(note.id) ||
      k === normalizeKey(note.title) ||
      k === normalizeKey(basename(note.path)) ||
      k === normalizeKey(note.path) ||
      note.aliases.some((a) => normalizeKey(a) === k)
    );
  }

  private mustGet(id: string): Note {
    const n = this.get(id) ?? this.resolve(id);
    if (!n) throw new Error(`Note not found: ${id}`);
    return n;
  }
}

function rewriteOutsideCode(text: string, fn: (s: string) => string): string {
  // Split into fenced code / inline code / other and only rewrite "other".
  const parts = text.split(/(^\s{0,3}(?:`{3,}|~{3,})[^\n]*\n[\s\S]*?^\s{0,3}(?:`{3,}|~{3,})[ \t]*$|`+[^`\n]*`+)/m);
  return parts.map((p, i) => (i % 2 === 1 ? p : fn(p))).join("");
}

function rewriteFieldValues(fields: Fields, fn: (s: string) => string): Fields {
  const walk = (v: FieldValue): FieldValue => {
    if (typeof v === "string") return fn(v);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, k === "title" || k === "id" ? v : walk(v)]));
}
