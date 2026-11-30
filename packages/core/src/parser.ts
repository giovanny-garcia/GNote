import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { basename, maskCode, slugify } from "./text.js";
import type { FieldValue, Fields, Heading, Note, WikiLink } from "./types.js";

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;
/** `[[target#section|label]]`, optionally prefixed with `!` for transclusion. */
export const WIKILINK = /(!?)\[\[([^\[\]\n|#]*)(?:#([^\[\]\n|]*))?(?:\|([^\[\]\n]*))?\]\]/g;
/** `[label](path/to/note.md)` or `[label](path.md#section)` — project docs link by path, not wikilink. */
const MD_LINK = /\[([^\]]*)\]\(\s*<?([^<>\s)]+\.md)(#[^<>\s)]*)?>?(?:\s+"[^"]*")?\s*\)/g;

/** Resolve a markdown link target to a vault-relative path, relative to the note's own folder. */
function resolveMdTarget(notePath: string, target: string): string {
  let t = target;
  try {
    t = decodeURIComponent(t);
  } catch { /* keep raw */ }
  const dir = notePath.includes("/") ? notePath.slice(0, notePath.lastIndexOf("/")) : "";
  const segs = t.startsWith("/") ? t.split("/") : `${dir ? dir + "/" : ""}${t}`.split("/");
  const out: string[] = [];
  for (const s of segs) {
    if (!s || s === ".") continue;
    else if (s === "..") out.pop();
    else out.push(s);
  }
  return out.join("/");
}

export function splitFrontmatter(raw: string): { fields: Fields; body: string } {
  const m = FRONTMATTER.exec(raw);
  if (!m) return { fields: {}, body: raw };
  let fields: Fields = {};
  try {
    const parsed = parseYaml(m[1]);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) fields = parsed as Fields;
  } catch {
    // Malformed frontmatter is treated as body text rather than failing the whole vault.
    return { fields: {}, body: raw };
  }
  return { fields: normalizeFields(fields), body: raw.slice(m[0].length) };
}

function normalizeFields(fields: Fields): Fields {
  const out: Fields = {};
  for (const [k, v] of Object.entries(fields)) out[k] = normalizeValue(v);
  return out;
}

function normalizeValue(v: unknown): FieldValue {
  if (v instanceof Date) return v.toISOString().slice(0, v.getUTCHours() || v.getUTCMinutes() ? 19 : 10);
  if (Array.isArray(v)) return v.map(normalizeValue);
  if (v && typeof v === "object") {
    // YAML parses an unquoted `[[Note]]` as a nested array; turn it back into a link.
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, normalizeValue(x)]));
  }
  return v as FieldValue;
}

export function serializeNote(fields: Fields, body: string): string {
  const clean = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined));
  if (Object.keys(clean).length === 0) return body;
  const yaml = stringifyYaml(clean, { lineWidth: 0 }).trimEnd();
  return `---\n${yaml}\n---\n\n${body.replace(/^\n+/, "")}`;
}

export function extractLinks(body: string): WikiLink[] {
  const masked = maskCode(body);
  const links: WikiLink[] = [];
  const lineStarts = [0];
  for (let i = 0; i < body.length; i++) if (body[i] === "\n") lineStarts.push(i + 1);
  for (const m of masked.matchAll(WIKILINK)) {
    const target = m[2].trim();
    const section = m[3]?.trim();
    if (!target && !section) continue;
    const start = m.index!;
    let line = 0;
    while (line + 1 < lineStarts.length && lineStarts[line + 1] <= start) line++;
    links.push({
      target,
      section: section || undefined,
      label: m[4]?.trim() || undefined,
      embed: m[1] === "!",
      kind: "body",
      position: { start, end: start + m[0].length, line: line + 1 },
    });
  }
  return links;
}

/** Markdown links to `.md` files — the way repo docs cross-reference. Targets become
 *  vault-relative paths so `resolve` hits the path index (external URLs skipped). */
export function extractMdLinks(body: string, notePath: string): WikiLink[] {
  const masked = maskCode(body);
  const links: WikiLink[] = [];
  const lineStarts = [0];
  for (let i = 0; i < body.length; i++) if (body[i] === "\n") lineStarts.push(i + 1);
  for (const m of masked.matchAll(MD_LINK)) {
    const target = m[2];
    if (target.includes("://")) continue; // external URL
    const start = m.index!;
    let line = 0;
    while (line + 1 < lineStarts.length && lineStarts[line + 1] <= start) line++;
    links.push({
      target: resolveMdTarget(notePath, target),
      section: m[3]?.replace(/^#/, "").trim() || undefined,
      label: m[1]?.trim() || undefined,
      embed: false,
      kind: "body",
      position: { start, end: start + m[0].length, line: line + 1 },
    });
  }
  return links;
}

/** Typed relations: frontmatter values like `depends_on: "[[Pump]]"` or lists of them. */
export function extractFieldLinks(fields: Fields): WikiLink[] {
  const links: WikiLink[] = [];
  const visit = (kind: string, v: FieldValue) => {
    if (typeof v === "string") {
      for (const m of v.matchAll(WIKILINK)) {
        const target = m[2].trim();
        if (target) links.push({ target, section: m[3]?.trim() || undefined, label: m[4]?.trim() || undefined, embed: false, kind });
      }
    } else if (Array.isArray(v)) {
      // Unquoted YAML `[[Note]]` parses as [["Note"]].
      if (v.length === 1 && Array.isArray(v[0]) && v[0].length === 1 && typeof v[0][0] === "string") {
        links.push({ target: v[0][0].trim(), embed: false, kind });
      } else v.forEach((x) => visit(kind, x));
    } else if (v && typeof v === "object") {
      for (const x of Object.values(v)) visit(kind, x);
    }
  };
  for (const [k, v] of Object.entries(fields)) if (k !== "id" && k !== "title") visit(k, v);
  return links;
}

export function extractHeadings(body: string): Heading[] {
  const masked = maskCode(body);
  const headings: Heading[] = [];
  const seen = new Map<string, number>();
  masked.split("\n").forEach((line, i) => {
    const m = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (!m) return;
    const text = m[2].replace(WIKILINK, (_s, _e, t, _sec, label) => label || t);
    let slug = slugify(text);
    const n = seen.get(slug) ?? 0;
    seen.set(slug, n + 1);
    if (n) slug = `${slug}-${n}`;
    headings.push({ level: m[1].length, text, slug, line: i + 1 });
  });
  return headings;
}

function toStringList(v: FieldValue | undefined): string[] {
  if (v == null) return [];
  if (Array.isArray(v)) return v.flat(Infinity as 1).filter((x) => x != null).map((x) => String(x).trim()).filter(Boolean);
  return String(v)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Inline `#tags` in the body (not headings, not inside code). */
function extractInlineTags(body: string): string[] {
  const masked = maskCode(body);
  const tags: string[] = [];
  for (const m of masked.matchAll(/(?:^|[\s(])#([\p{L}\p{N}_][\p{L}\p{N}_\-/]*)/gu)) tags.push(m[1]);
  return tags;
}

export function parseNote(path: string, raw: string): Note {
  const { fields, body } = splitFrontmatter(raw);
  const headings = extractHeadings(body);
  const h1 = headings.find((h) => h.level === 1);
  const title = (typeof fields.title === "string" && fields.title.trim()) || h1?.text || basename(path);
  const id = fields.id != null && String(fields.id).trim() ? String(fields.id).trim() : basename(path);
  const tags = [...new Set([...toStringList(fields.tags), ...extractInlineTags(body)].map((t) => t.replace(/^#/, "")))];
  return {
    id,
    path,
    title,
    aliases: toStringList(fields.aliases),
    tags,
    fields,
    body,
    links: [...extractLinks(body), ...extractFieldLinks(fields), ...extractMdLinks(body, path)],
    headings,
    raw,
  };
}

/** Text of a section (heading line excluded) up to the next heading of the same or higher level. */
export function extractSection(note: Pick<Note, "body" | "headings">, section: string): string | undefined {
  return sectionRange(note, section)?.text;
}

/** Like `extractSection`, plus the 0-based body line the returned text starts on. */
export function sectionRange(note: Pick<Note, "body" | "headings">, section: string): { text: string; line: number } | undefined {
  const key = slugify(section);
  const idx = note.headings.findIndex((h) => h.slug === key || slugify(h.text) === key);
  if (idx < 0) return undefined;
  const h = note.headings[idx];
  const next = note.headings.slice(idx + 1).find((x) => x.level <= h.level);
  const lines = note.body.split("\n").slice(h.line, next ? next.line - 1 : undefined);
  let line = h.line;
  while (lines.length && !lines[0].trim()) (lines.shift(), line++);
  return { text: lines.join("\n").trim(), line };
}

const TASK_LINE = /^((?:\s*>)*\s*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\].*)$/;

/** Flip the `- [ ]` / `- [x]` checkbox on a 0-based line of `text`. */
export function toggleTask(text: string, line: number): string {
  const lines = text.split("\n");
  const m = TASK_LINE.exec(lines[line] ?? "");
  if (!m) throw new Error(`No task on line ${line + 1}`);
  lines[line] = m[1] + (m[2] === " " ? "x" : " ") + m[3];
  return lines.join("\n");
}
