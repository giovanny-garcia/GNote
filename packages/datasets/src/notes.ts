import { RESERVED_FIELDS, normalizeKey, type FieldValue, type Fields, type Note, type NoteDraft, type Vault } from "@gnote/core";
import type { Row } from "./codecs.js";

export interface ImportOptions {
  /** Column holding the note title, or a `{{column}}` template. Defaults to `title`, `name`, then the first column. */
  title?: string;
  /** Markdown body template with `{{column}}` placeholders. Defaults to an empty body (data lives in frontmatter). */
  body?: string;
  /** Column used to match existing notes for upserts (compared against the same field, then id/title). */
  key?: string;
  /** Columns whose values should become `[[wikilinks]]` (comma-separated cells become lists of links). */
  links?: string[];
  /** Tags added to every imported note; `{{column}}` placeholders allowed. */
  tags?: string[];
  /** Folder for new notes. */
  folder?: string;
  /** Only keep these columns as fields. */
  columns?: string[];
  /** Rename columns: `{ "Flow (m3/h)": "flow_rate" }`. */
  rename?: Record<string, string>;
  /** Static fields added to every note, e.g. `{ source: "plant.csv" }`. */
  fields?: Fields;
  /** Compute but don't write. */
  dryRun?: boolean;
}

export interface ImportPlanItem {
  action: "create" | "update" | "skip";
  title: string;
  id?: string;
  fields: Fields;
  body?: string;
  reason?: string;
}

/** `{{column}}` substitution for templates; unknown columns render empty. */
export function fillTemplate(tpl: string, row: Row): string {
  return tpl.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_m, key: string) => {
    const v = row[key] ?? row[Object.keys(row).find((k) => k.toLowerCase() === key.toLowerCase()) ?? ""];
    if (v == null) return "";
    if (Array.isArray(v)) return v.map((x) => (typeof x === "object" ? JSON.stringify(x) : String(x))).join(", ");
    return typeof v === "object" ? JSON.stringify(v) : String(v);
  });
}

function asLinks(v: FieldValue): FieldValue {
  const wrap = (s: string) => (/^\[\[.*\]\]$/.test(s.trim()) ? s.trim() : `[[${s.trim()}]]`);
  if (v == null || v === "") return v;
  if (Array.isArray(v)) return v.map((x) => (x == null ? x : wrap(String(x))));
  const parts = String(v)
    .split(/[,;]/)
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length > 1 ? parts.map(wrap) : wrap(String(v));
}

function fieldKey(col: string): string {
  return col.trim();
}

/** Turn dataset rows into note drafts (pure: no vault access). */
export function rowsToDrafts(rows: Row[], opts: ImportOptions = {}): NoteDraft[] {
  return rows.map((original, i) => {
    const row: Row = {};
    for (const [k, v] of Object.entries(original)) row[opts.rename?.[k] ?? k] = v;
    const cols = Object.keys(row);
    const titleSpec = opts.title ?? cols.find((c) => /^(title|name)$/i.test(c)) ?? cols[0];
    const title = (titleSpec?.includes("{{") ? fillTemplate(titleSpec, row) : String(row[titleSpec] ?? "")).trim() || `Row ${i + 1}`;
    const fields: Fields = { ...(opts.fields ?? {}) };
    const keep = opts.columns ? new Set(opts.columns) : undefined;
    for (const [k, v] of Object.entries(row)) {
      if (k === titleSpec && !titleSpec.includes("{{") && !opts.key) continue;
      if (keep && !keep.has(k) && k !== opts.key) continue;
      if (k.toLowerCase() === "tags" || k.toLowerCase() === "aliases") continue;
      fields[fieldKey(k)] = opts.links?.includes(k) ? asLinks(v) : v;
    }
    const tagCol = Object.keys(row).find((k) => k.toLowerCase() === "tags");
    const aliasCol = Object.keys(row).find((k) => k.toLowerCase() === "aliases");
    const split = (v: FieldValue | undefined) => (v == null ? [] : Array.isArray(v) ? v.map(String) : String(v).split(/[,;]/).map((s) => s.trim()).filter(Boolean));
    const tags = [...(opts.tags ?? []).map((t) => fillTemplate(t, row).trim()).filter(Boolean), ...split(tagCol ? row[tagCol] : undefined)];
    return {
      title,
      body: opts.body ? fillTemplate(opts.body, row) : "",
      fields,
      tags: [...new Set(tags)],
      aliases: split(aliasCol ? row[aliasCol] : undefined),
      folder: opts.folder,
    };
  });
}

/** Import rows into a vault, updating notes that match on `key` (or title) instead of duplicating them. */
export async function importRows(vault: Vault, rows: Row[], opts: ImportOptions = {}): Promise<ImportPlanItem[]> {
  const drafts = rowsToDrafts(rows, opts);
  const plan: ImportPlanItem[] = [];
  const byKey = new Map<string, Note>();
  if (opts.key) {
    for (const n of vault.notes()) {
      const v = n.fields[opts.key];
      if (v != null) byKey.set(normalizeKey(String(v)), n);
    }
  }
  for (const d of drafts) {
    const keyVal = opts.key ? d.fields?.[opts.key] : undefined;
    const existing = (keyVal != null ? byKey.get(normalizeKey(String(keyVal))) ?? vault.resolve(String(keyVal)) : undefined) ?? vault.resolve(d.title);
    if (existing) {
      const fields: Fields = { ...d.fields };
      if (d.tags?.length) fields.tags = [...new Set([...toList(existing.fields.tags), ...d.tags])];
      const changed = Object.entries(fields).some(([k, v]) => JSON.stringify(existing.fields[k]) !== JSON.stringify(v)) || (!!opts.body && d.body !== existing.body);
      if (!changed) {
        plan.push({ action: "skip", title: existing.title, id: existing.id, fields, reason: "unchanged" });
        continue;
      }
      plan.push({ action: "update", title: existing.title, id: existing.id, fields, body: opts.body ? d.body : undefined });
      if (!opts.dryRun) await vault.update(existing.id, { fields, body: opts.body ? d.body : undefined });
    } else {
      plan.push({ action: "create", title: d.title, fields: d.fields ?? {}, body: d.body });
      if (!opts.dryRun) {
        const n = await vault.create(d);
        plan[plan.length - 1].id = n.id;
        if (opts.key && keyVal != null) byKey.set(normalizeKey(String(keyVal)), n);
      }
    }
  }
  return plan;
}

function toList(v: FieldValue | undefined): string[] {
  return v == null ? [] : Array.isArray(v) ? v.map(String) : [String(v)];
}

export interface ExportOptions {
  /** Columns to include. Defaults to `id`, `title`, then every field seen. */
  columns?: string[];
  includeBody?: boolean;
  includeMeta?: boolean;
  /** Supply evaluated fields (e.g. from the variables engine) instead of raw frontmatter. */
  readFields?: (note: Note) => Fields;
}

/** Turn notes into dataset rows. Computed fields are exported as values when `readFields` is given. */
export function notesToRows(notes: Note[], opts: ExportOptions = {}): Row[] {
  const rows = notes.map((n) => {
    const fields = opts.readFields ? opts.readFields(n) : n.fields;
    const row: Row = { id: n.id, title: n.title };
    if (opts.includeMeta !== false) {
      row.path = n.path;
      if (n.tags.length) row.tags = n.tags;
      if (n.aliases.length) row.aliases = n.aliases;
    }
    for (const [k, v] of Object.entries(fields)) if (!RESERVED_FIELDS.has(k) || k === "created" || k === "updated") row[k] = v;
    if (opts.includeBody) row.body = n.body.trim();
    return row;
  });
  if (!opts.columns) return rows;
  return rows.map((r) => Object.fromEntries(opts.columns!.map((c) => [c, r[c] ?? null])));
}
