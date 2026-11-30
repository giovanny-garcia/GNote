import MiniSearch from "minisearch";
import { normalizeKey, type FieldValue, type Note } from "@gnote/core";
import type { LinkGraph, NoteSource } from "@gnote/graph";
import { parseQuery, type Filter, type ParsedQuery } from "./query.js";

export * from "./query.js";

export interface SearchHit {
  id: string;
  title: string;
  path: string;
  tags: string[];
  score: number;
  snippet: string;
}

export interface SearchOptions {
  limit?: number;
  offset?: number;
}

/** Hook for resolving computed values (e.g. from the variables engine) in field filters. */
export type FieldReader = (note: Note, field: string) => FieldValue | undefined;

interface Doc {
  id: string;
  title: string;
  aliases: string;
  tags: string;
  body: string;
  fields: string;
}

function fieldText(v: FieldValue): string {
  if (v == null) return "";
  if (Array.isArray(v)) return v.map(fieldText).join(" ");
  if (typeof v === "object") return Object.values(v).map(fieldText).join(" ");
  return String(v);
}

function stripMarkdown(s: string): string {
  return s
    .replace(/!?\[\[([^\]|#]*)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]/g, (_m, t, l) => l || t)
    .replace(/[#>*_`~]+/g, " ")
    .replace(/\s+/g, " ");
}

export class SearchEngine {
  private index!: MiniSearch<Doc>;
  private readField: FieldReader;

  constructor(
    private readonly source: NoteSource,
    private readonly graph: LinkGraph,
    opts: { readField?: FieldReader } = {},
  ) {
    this.readField = opts.readField ?? ((n, f) => n.fields[f]);
    this.rebuild();
  }

  setFieldReader(reader: FieldReader) {
    this.readField = reader;
  }

  private toDoc(n: Note): Doc {
    const fields = Object.entries(n.fields)
      .filter(([k]) => !["id", "title", "aliases", "tags"].includes(k))
      .map(([k, v]) => `${k} ${fieldText(v)}`)
      .join(" ");
    return { id: n.id, title: n.title, aliases: n.aliases.join(" "), tags: n.tags.join(" "), body: stripMarkdown(n.body), fields };
  }

  rebuild(): void {
    this.index = new MiniSearch<Doc>({
      fields: ["title", "aliases", "tags", "body", "fields"],
      storeFields: [],
      searchOptions: { boost: { title: 4, aliases: 3, tags: 2, fields: 1.5 }, prefix: true, fuzzy: 0.2, combineWith: "AND" },
      tokenize: (s) => s.toLowerCase().split(/[^\p{L}\p{N}_]+/u).filter(Boolean),
    });
    this.index.addAll(this.source.notes().map((n) => this.toDoc(n)));
  }

  upsert(note: Note, previousId?: string): void {
    for (const id of new Set([previousId, note.id])) if (id && this.index.has(id)) this.index.discard(id);
    this.index.add(this.toDoc(note));
  }

  remove(id: string): void {
    if (this.index.has(id)) this.index.discard(id);
  }

  search(query: string | ParsedQuery, opts: SearchOptions = {}): { total: number; hits: SearchHit[] } {
    const q = typeof query === "string" ? parseQuery(query) : query;
    const { limit = 50, offset = 0 } = opts;
    let scored: { note: Note; score: number }[];
    const text = q.terms.join(" ");
    if (text) {
      let results = this.index.search(text);
      if (!results.length) results = this.index.search(text, { combineWith: "OR" });
      scored = results.flatMap((r) => {
        const note = this.source.get(r.id as string);
        return note ? [{ note, score: r.score }] : [];
      });
    } else {
      scored = this.source
        .notes()
        .map((note) => ({ note, score: 0 }))
        .sort((a, b) => a.note.title.localeCompare(b.note.title));
    }
    const filtered = scored.filter(({ note }) => this.matches(note, q));
    const terms = [...q.phrases, ...q.terms];
    return {
      total: filtered.length,
      hits: filtered.slice(offset, offset + limit).map(({ note, score }) => ({
        id: note.id,
        title: note.title,
        path: note.path,
        tags: note.tags,
        score,
        snippet: snippet(stripMarkdown(note.body), terms),
      })),
    };
  }

  /** Notes matching a query, ignoring paging. Used by `notes("...")` in expressions and query blocks. */
  select(query: string): Note[] {
    return this.search(query, { limit: Number.MAX_SAFE_INTEGER }).hits.map((h) => this.source.get(h.id)!);
  }

  /** Title / alias completion for `[[` autocompletion. */
  suggest(prefix: string, limit = 10): { id: string; title: string; match: string }[] {
    const p = normalizeKey(prefix);
    const out: { id: string; title: string; match: string; rank: number }[] = [];
    for (const n of this.source.notes()) {
      const names = [n.title, ...n.aliases];
      let best: { match: string; rank: number } | undefined;
      for (const name of names) {
        const k = normalizeKey(name);
        const rank = !p ? 3 : k === p ? 0 : k.startsWith(p) ? 1 : k.includes(p) ? 2 : -1;
        if (rank >= 0 && (!best || rank < best.rank)) best = { match: name, rank };
      }
      if (best) out.push({ id: n.id, title: n.title, ...best });
    }
    if (p && out.length < limit) {
      const seen = new Set(out.map((o) => o.id));
      for (const r of this.index.search(prefix, { fields: ["title", "aliases"], prefix: true, fuzzy: 0.3 })) {
        const n = this.source.get(r.id as string);
        if (n && !seen.has(n.id)) out.push({ id: n.id, title: n.title, match: n.title, rank: 4 });
      }
    }
    return out
      .sort((a, b) => a.rank - b.rank || a.title.length - b.title.length || a.title.localeCompare(b.title))
      .slice(0, limit)
      .map(({ rank: _r, ...rest }) => rest);
  }

  private matches(note: Note, q: ParsedQuery): boolean {
    const hay = `${note.title}\n${note.aliases.join(" ")}\n${note.body}\n${fieldText(note.fields)}`.toLowerCase();
    if (!q.phrases.every((p) => hay.includes(p))) return false;
    if (q.excluded.some((x) => hay.includes(x))) return false;
    return q.filters.every((f) => this.matchFilter(note, f) !== f.negate);
  }

  private matchFilter(note: Note, f: Filter): boolean {
    const v = f.value.toLowerCase();
    switch (f.key) {
      case "tag":
      case "tags":
        return note.tags.some((t) => {
          const tl = t.toLowerCase();
          return tl === v || tl.startsWith(v + "/");
        });
      case "links-to":
      case "linksto": {
        const target = this.source.resolve(f.value);
        return note.links.some((l) => (target ? this.source.resolve(l.target)?.id === target.id : normalizeKey(l.target) === normalizeKey(f.value)));
      }
      case "linked-from":
      case "from": {
        const src = this.source.resolve(f.value);
        return !!src && this.graph.outgoing(src.id).some((e) => e.to === note.id);
      }
      case "path":
        return note.path.toLowerCase().startsWith(v.replace(/^\//, ""));
      case "title":
        return note.title.toLowerCase().includes(v) || note.aliases.some((a) => a.toLowerCase().includes(v));
      case "id":
        return note.id.toLowerCase() === v;
      case "has":
        return this.readField(note, f.value) != null;
      case "is":
        if (v === "orphan") return this.graph.backlinks(note.id).length === 0 && this.graph.outgoing(note.id).every((e) => !e.to || e.to === note.id);
        if (v === "broken") return this.graph.outgoing(note.id).some((e) => !e.to);
        if (v === "embedded" || v === "transcluded") return this.graph.backlinks(note.id).some((e) => e.embed);
        return false;
      default:
        return compare(this.readField(note, f.key), f.op, f.value);
    }
  }
}

function compare(actual: FieldValue | undefined, op: Filter["op"], expected: string): boolean {
  if (actual == null) return op === "!=";
  if (Array.isArray(actual)) return op === "!=" ? actual.every((a) => compare(a, op, expected)) : actual.some((a) => compare(a, op, expected));
  const a = typeof actual === "object" ? JSON.stringify(actual) : String(actual);
  const an = Number(a);
  const en = Number(expected);
  const numeric = a.trim() !== "" && expected.trim() !== "" && !Number.isNaN(an) && !Number.isNaN(en);
  const cmp = numeric ? an - en : a.toLowerCase().localeCompare(expected.toLowerCase());
  const al = a.replace(/^\[\[|\]\]$/g, "").toLowerCase();
  switch (op) {
    case ":":
      return numeric ? an === en : al.includes(expected.toLowerCase());
    case "=":
      return numeric ? an === en : al === expected.toLowerCase();
    case "!=":
      return numeric ? an !== en : al !== expected.toLowerCase();
    case ">":
      return cmp > 0;
    case ">=":
      return cmp >= 0;
    case "<":
      return cmp < 0;
    case "<=":
      return cmp <= 0;
  }
}

function snippet(text: string, terms: string[], radius = 80): string {
  const lower = text.toLowerCase();
  let idx = -1;
  for (const t of terms) {
    const i = lower.indexOf(t.toLowerCase());
    if (i >= 0 && (idx < 0 || i < idx)) idx = i;
  }
  if (idx < 0) return text.slice(0, radius * 2).trim() + (text.length > radius * 2 ? "…" : "");
  const start = Math.max(0, idx - radius);
  const end = Math.min(text.length, idx + radius);
  return (start > 0 ? "…" : "") + text.slice(start, end).trim() + (end < text.length ? "…" : "");
}
