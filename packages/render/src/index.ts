import MarkdownIt from "markdown-it";
import footnotePlugin from "markdown-it-footnote";

// @types/markdown-it-footnote targets a different @types/markdown-it build; the runtime API is identical.
const footnote = footnotePlugin as unknown as (md: MarkdownIt) => void;
import type StateBlock from "markdown-it/lib/rules_block/state_block.mjs";
import type StateInline from "markdown-it/lib/rules_inline/state_inline.mjs";
import type Token from "markdown-it/lib/token.mjs";
import { RESERVED_FIELDS, WIKILINK, maskCode, sectionRange, slugify, type FieldValue, type Note } from "@gnote/core";
import type { LinkGraph } from "@gnote/graph";
import { NoteValue, display, type Value, type VariableEngine } from "@gnote/variables";
import { getCodec } from "@gnote/datasets";

export interface RenderHost {
  vault: {
    get(id: string): Note | undefined;
    resolve(target: string): Note | undefined;
    resolveDetailed?(target: string): { note: Note; via: string } | undefined;
  };
  graph: LinkGraph;
  variables?: VariableEngine;
  /** Powers ```query blocks. */
  query?(q: string): Note[];
  /** Resolves `![[image.png]]`-style attachment references to vault-relative paths. */
  files?: { resolve(target: string, fromPath?: string): string | undefined };
}

export interface RenderOptions {
  href?: (note: Note, section?: string) => string;
  newHref?: (title: string) => string;
  maxEmbedDepth?: number;
  /** URL of an attachment, given its vault-relative path. */
  fileHref?: (path: string) => string;
  tagHref?: (tag: string) => string;
  /** Notes rendered without `{{variable}}` interpolation (e.g. templates). */
  skipVariables?: (note: Note) => boolean;
}

export interface TocEntry {
  level: number;
  text: string;
  slug: string;
}

export interface InfoboxRow {
  key: string;
  label: string;
  html: string;
  computed: boolean;
  error?: string;
}

export interface BacklinkGroup {
  id: string;
  title: string;
  kinds: string[];
  embed: boolean;
}

export interface RenderedPage {
  id: string;
  title: string;
  path: string;
  exists: true;
  redirectedFrom?: string;
  html: string;
  toc: TocEntry[];
  infobox: InfoboxRow[];
  categories: string[];
  aliases: string[];
  backlinks: BacklinkGroup[];
  redLinks: string[];
}

export interface MissingPage {
  exists: false;
  title: string;
  /** Notes that already link to this (red-linked) title. */
  wantedBy: { id: string; title: string }[];
}

interface Env {
  noteId?: string;
  depth: number;
  stack: string[];
  slugs: Map<string, number>;
  redLinks: Set<string>;
  /** 0-based body line of the first rendered line, so task checkboxes can point back at the source. */
  lineOffset: number;
}

const IMAGE_EXT = /\.(png|jpe?g|gif|svg|webp|bmp|avif|ico)$/i;
const AUDIO_EXT = /\.(mp3|wav|ogg|m4a|flac|webm)$/i;
const VIDEO_EXT = /\.(mp4|mov|mkv|ogv)$/i;
const FILE_EXT = /\.[a-z0-9]{1,5}$/i;
const CALLOUT = /^\[!([\w-]+)\]([+-]?)[ \t]*(.*)$/;
const TASK = /^\[([ xX])\][ \t]+/;
const TAG_CHAR = /[\p{L}\p{N}_\-/]/u;

export const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Variable errors are smuggled through Markdown as inline code starting with this marker. */
const ERR_MARK = "\uE000";

function humanize(key: string): string {
  const s = key.replace(/[_\-]+/g, " ").trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

interface WikiMeta {
  target: string;
  section?: string;
  label?: string;
  embed: boolean;
}

function parseInner(inner: string, embed: boolean): WikiMeta | undefined {
  const m = /^([^|#]*)(?:#([^|]*))?(?:\|(.*))?$/.exec(inner);
  if (!m) return undefined;
  const target = m[1].trim();
  const section = m[2]?.trim() || undefined;
  if (!target && !section) return undefined;
  return { target, section, label: m[3]?.trim() || undefined, embed };
}

/**
 * Renders notes like Wikipedia articles: resolved [[links]], red links for missing pages,
 * ![[transclusion]], {{variables}}, infobox, TOC, categories and "What links here".
 */
export class WikiRenderer {
  private md: MarkdownIt;
  private href: (note: Note, section?: string) => string;
  private newHref: (title: string) => string;
  private maxDepth: number;
  private fileHref: (path: string) => string;
  private tagHref: (tag: string) => string;
  private skipVariables?: (note: Note) => boolean;

  constructor(
    private readonly host: RenderHost,
    opts: RenderOptions = {},
  ) {
    this.href = opts.href ?? ((n, s) => `/note/${encodeURIComponent(n.id)}${s ? `#${slugify(s)}` : ""}`);
    this.newHref = opts.newHref ?? ((t) => `/new?title=${encodeURIComponent(t)}`);
    this.fileHref = opts.fileHref ?? ((p) => `/api/files/${p.split("/").map(encodeURIComponent).join("/")}`);
    this.tagHref = opts.tagHref ?? ((t) => `/search?q=${encodeURIComponent(`tag:${t}`)}`);
    this.skipVariables = opts.skipVariables;
    this.maxDepth = opts.maxEmbedDepth ?? 3;
    this.md = new MarkdownIt({ html: false, linkify: true, typographer: false }).use(footnote);
    this.installPlugins();
  }

  private installPlugins() {
    const md = this.md;

    md.inline.ruler.before("link", "wikilink", (state: StateInline, silent: boolean) => {
      const src = state.src;
      const embed = src.charCodeAt(state.pos) === 0x21;
      const start = embed ? state.pos + 1 : state.pos;
      if (!src.startsWith("[[", start)) return false;
      const end = src.indexOf("]]", start + 2);
      if (end < 0) return false;
      const inner = src.slice(start + 2, end);
      if (/[\n\[\]]/.test(inner)) return false;
      const meta = parseInner(inner, embed);
      if (!meta) return false;
      if (!silent) state.push("wikilink", "", 0).meta = meta;
      state.pos = end + 2;
      return true;
    });

    md.block.ruler.before("paragraph", "transclusion", (state: StateBlock, startLine: number, _end: number, silent: boolean) => {
      const line = state.src.slice(state.bMarks[startLine] + state.tShift[startLine], state.eMarks[startLine]);
      const m = /^!\[\[([^\[\]\n]+)\]\]\s*$/.exec(line);
      if (!m) return false;
      const meta = parseInner(m[1], true);
      if (!meta) return false;
      if (!silent) {
        const t = state.push("transclusion", "", 0);
        t.meta = meta;
        t.map = [startLine, startLine + 1];
      }
      state.line = startLine + 1;
      return true;
    });

    // ==highlight==
    md.inline.ruler.before("emphasis", "highlight", (state: StateInline, silent: boolean) => {
      const { src, pos } = state;
      if (!src.startsWith("==", pos) || /\s|=/.test(src[pos + 2] ?? " ")) return false;
      const end = src.indexOf("==", pos + 2);
      if (end < 0 || end > state.posMax || /\s/.test(src[end - 1])) return false;
      if (!silent) {
        const max = state.posMax;
        state.push("mark_open", "mark", 1);
        state.pos = pos + 2;
        state.posMax = end;
        state.md.inline.tokenize(state);
        state.push("mark_close", "mark", -1);
        state.posMax = max;
      }
      state.pos = end + 2;
      return true;
    });

    // #inline/tags
    md.inline.ruler.before("text", "hashtag", (state: StateInline, silent: boolean) => {
      const { src, pos } = state;
      if (src.charCodeAt(pos) !== 0x23 || (pos > 0 && !/[\s(]/.test(src[pos - 1]))) return false;
      let end = pos + 1;
      while (end < state.posMax && TAG_CHAR.test(src[end])) end++;
      const tag = src.slice(pos + 1, end).replace(/[/-]+$/, "");
      if (!tag || /^[\d/-]+$/.test(tag)) return false;
      if (!silent) state.push("hashtag", "", 0).meta = { tag };
      state.pos = pos + 1 + tag.length;
      return true;
    });
    md.renderer.rules.hashtag = (tokens: Token[], idx: number) => {
      const tag = (tokens[idx].meta as { tag: string }).tag;
      return `<a class="tag" href="${escapeHtml(this.tagHref(tag))}" data-tag="${escapeHtml(tag)}">#${escapeHtml(tag)}</a>`;
    };

    // > [!note] Callouts and - [ ] tasks (run before inline parsing so the markers can be stripped).
    md.core.ruler.before("inline", "obsidian_blocks", (state) => {
      const tokens = state.tokens;
      const env = state.env as Env;
      for (let i = 0; i < tokens.length; i++) {
        const t = tokens[i];
        if (t.type === "blockquote_open" && tokens[i + 1]?.type === "paragraph_open" && tokens[i + 2]?.type === "inline") {
          const inline = tokens[i + 2];
          const nl = inline.content.indexOf("\n");
          const first = nl < 0 ? inline.content : inline.content.slice(0, nl);
          const m = CALLOUT.exec(first);
          if (!m) continue;
          inline.content = nl < 0 ? "" : inline.content.slice(nl + 1);
          let depth = 0;
          for (let j = i; j < tokens.length; j++) {
            if (tokens[j].type === "blockquote_open") depth++;
            else if (tokens[j].type === "blockquote_close" && --depth === 0) {
              tokens[j].type = "callout_close";
              tokens[j].meta = { fold: m[2] };
              break;
            }
          }
          t.type = "callout_open";
          t.meta = { type: m[1].toLowerCase(), fold: m[2], title: m[3].trim() };
          if (!inline.content.trim()) {
            tokens[i + 1].hidden = tokens[i + 3].hidden = true;
          }
        } else if (t.type === "list_item_open") {
          const inline = tokens[i + 2]?.type === "inline" && tokens[i + 1].type === "paragraph_open" ? tokens[i + 2] : undefined;
          const m = inline && TASK.exec(inline.content);
          if (!inline || !m) continue;
          inline.content = inline.content.slice(m[0].length);
          t.meta = { task: m[1] !== " ", line: (t.map?.[0] ?? 0) + (env.lineOffset ?? 0), noteId: env.noteId };
        }
      }
    });
    md.renderer.rules.callout_open = (tokens: Token[], idx: number, _o: unknown, env: Env) => {
      const { type, fold, title } = tokens[idx].meta as { type: string; fold: string; title: string };
      const label = title ? this.md.renderInline(title, env) : escapeHtml(type.charAt(0).toUpperCase() + type.slice(1));
      const head = `<span class="callout-icon"></span><span class="callout-title-inner">${label}</span>`;
      return fold
        ? `<details class="callout" data-callout="${escapeHtml(type)}"${fold === "+" ? " open" : ""}><summary class="callout-title">${head}</summary><div class="callout-content">\n`
        : `<div class="callout" data-callout="${escapeHtml(type)}"><div class="callout-title">${head}</div><div class="callout-content">\n`;
    };
    md.renderer.rules.callout_close = (tokens: Token[], idx: number) => ((tokens[idx].meta as { fold: string }).fold ? "</div></details>\n" : "</div></div>\n");
    md.renderer.rules.list_item_open = (tokens: Token[], idx: number, options, _env: Env, self) => {
      const meta = tokens[idx].meta as { task: boolean; line: number; noteId?: string } | null;
      if (!meta || meta.task === undefined) return self.renderToken(tokens, idx, options);
      const note = meta.noteId ? ` data-note-id="${escapeHtml(meta.noteId)}"` : "";
      return `<li class="task-list-item${meta.task ? " is-checked" : ""}" data-task="${meta.task ? "x" : " "}"><input type="checkbox" class="task-checkbox" data-line="${meta.line}"${note}${meta.task ? " checked" : ""}> `;
    };

    // ![alt](relative/image.png) resolves against the vault.
    const defaultImage = md.renderer.rules.image!;
    md.renderer.rules.image = (tokens: Token[], idx: number, options, env: Env, self) => {
      const src = tokens[idx].attrGet("src") ?? "";
      if (src && !/^([a-z][a-z0-9+.-]*:|\/|#)/i.test(src)) {
        const from = env.noteId ? this.host.vault.get(env.noteId)?.path : undefined;
        const resolved = this.host.files?.resolve(decodeURI(src), from);
        if (resolved) tokens[idx].attrSet("src", this.fileHref(resolved));
      }
      return defaultImage(tokens, idx, options, env, self);
    };

    md.renderer.rules.wikilink = (tokens: Token[], idx: number, _o: unknown, env: Env) => this.renderLink(tokens[idx].meta as WikiMeta, env);
    md.renderer.rules.transclusion = (tokens: Token[], idx: number, _o: unknown, env: Env) => this.renderEmbed(tokens[idx].meta as WikiMeta, env);
    const defaultCode = md.renderer.rules.code_inline!;
    md.renderer.rules.code_inline = (tokens: Token[], idx: number, options, env: Env, self) => {
      const c = tokens[idx].content;
      if (c.startsWith(ERR_MARK)) return `<span class="var-error" title="Variable error">${escapeHtml(c.slice(1))}</span>`;
      return defaultCode(tokens, idx, options, env, self);
    };

    md.renderer.rules.heading_open = (tokens: Token[], idx: number, options, env: Env, self) => {
      const inline = tokens[idx + 1];
      const text = (inline?.content ?? "").replace(WIKILINK, (_s, _e, t, _sec, label) => label || t);
      let slug = slugify(text);
      const n = env.slugs.get(slug) ?? 0;
      env.slugs.set(slug, n + 1);
      if (n) slug = `${slug}-${n}`;
      tokens[idx].attrSet("id", slug);
      return self.renderToken(tokens, idx, options);
    };

    const defaultFence = md.renderer.rules.fence!;
    md.renderer.rules.fence = (tokens: Token[], idx: number, options, env: Env, self) => {
      const t = tokens[idx];
      const [lang, ...rest] = t.info.trim().split(/\s+/);
      try {
        if (lang === "query") return this.renderQueryBlock(t.content, env);
        if (lang === "dataset" || lang === "table") return this.renderDatasetBlock(t.content, rest[0] ?? "csv", env);
      } catch (e) {
        return `<div class="block-error">${escapeHtml(`${lang} block: ${e instanceof Error ? e.message : String(e)}`)}</div>`;
      }
      if (lang === "mermaid") return `<pre class="mermaid">${escapeHtml(t.content)}</pre>\n`;
      return defaultFence(tokens, idx, options, env, self);
    };
  }

  private renderLink(meta: WikiMeta, env: Env): string {
    const self = env.noteId ? this.host.vault.get(env.noteId) : undefined;
    const note = meta.target ? this.host.vault.resolve(meta.target) : self;
    const text = meta.label ?? (meta.target ? meta.target + (meta.section ? ` § ${meta.section}` : "") : (meta.section ?? ""));
    if (!note) {
      const file = this.resolveFile(meta.target, env);
      if (file) return meta.embed ? this.renderMedia(file, meta) : `<a class="wikilink file" href="${escapeHtml(this.fileHref(file))}" target="_blank" rel="noopener" data-file="${escapeHtml(file)}">${escapeHtml(meta.label ?? meta.target)}</a>`;
      env.redLinks.add(meta.target);
      return `<a class="wikilink new" href="${escapeHtml(this.newHref(meta.target))}" title="${escapeHtml(meta.target)} (page does not exist)">${escapeHtml(text)}</a>`;
    }
    const cls = meta.embed ? "wikilink embed-inline" : "wikilink";
    return `<a class="${cls}" href="${escapeHtml(this.href(note, meta.section))}" data-note-id="${escapeHtml(note.id)}" title="${escapeHtml(note.title)}">${escapeHtml(text)}</a>`;
  }

  private renderEmbed(meta: WikiMeta, env: Env): string {
    const self = env.noteId ? this.host.vault.get(env.noteId) : undefined;
    const note = meta.target ? this.host.vault.resolve(meta.target) : self;
    if (!note) {
      const file = this.resolveFile(meta.target, env);
      if (file) return `<p>${this.renderMedia(file, meta)}</p>\n`;
      env.redLinks.add(meta.target);
      return `<div class="transclusion missing">${this.renderLink({ ...meta, embed: false }, env)}</div>\n`;
    }
    const key = `${note.id}#${meta.section ?? ""}`;
    if (env.stack.includes(key) || env.depth >= this.maxDepth) {
      return `<div class="transclusion blocked">${this.renderLink({ ...meta, embed: false }, env)} <em>(embedding stopped: ${env.stack.includes(key) ? "circular" : "too deep"})</em></div>\n`;
    }
    const part = meta.section ? sectionRange(note, meta.section) : stripTitleHeading(note);
    if (part === undefined) return `<div class="transclusion missing">Section “${escapeHtml(meta.section!)}” not found in ${this.renderLink({ ...meta, section: undefined, embed: false }, env)}</div>\n`;
    const inner = this.renderBody(note.id, part.text, { ...env, noteId: note.id, depth: env.depth + 1, stack: [...env.stack, key], slugs: new Map(), lineOffset: part.line });
    const head = `<div class="transclusion-source">${this.renderLink({ target: note.title, section: meta.section, label: meta.label, embed: false }, env)}</div>`;
    return `<div class="transclusion" data-note-id="${escapeHtml(note.id)}">${head}${inner}</div>\n`;
  }

  private resolveFile(target: string, env: Env): string | undefined {
    if (!target || !this.host.files || !FILE_EXT.test(target) || /\.md$/i.test(target)) return undefined;
    const from = env.noteId ? this.host.vault.get(env.noteId)?.path : undefined;
    return this.host.files.resolve(target, from);
  }

  /** `![[file|300]]` / `![[file|300x200]]` embeds for images, audio, video and PDFs. */
  private renderMedia(file: string, meta: WikiMeta): string {
    const src = escapeHtml(this.fileHref(file));
    const size = /^(\d+)(?:x(\d+))?$/.exec(meta.label ?? "");
    const dims = size ? ` width="${size[1]}"${size[2] ? ` height="${size[2]}"` : ""}` : "";
    const alt = escapeHtml(size ? file.split("/").pop()! : (meta.label ?? file.split("/").pop()!));
    if (IMAGE_EXT.test(file)) return `<img class="embed-image" src="${src}" alt="${alt}"${dims} loading="lazy">`;
    if (AUDIO_EXT.test(file)) return `<audio class="embed-audio" src="${src}" controls></audio>`;
    if (VIDEO_EXT.test(file)) return `<video class="embed-video" src="${src}" controls${dims}></video>`;
    if (/\.pdf$/i.test(file)) return `<iframe class="embed-pdf" src="${src}${meta.section ? `#${escapeHtml(meta.section)}` : ""}"${dims || ' height="600"'}></iframe>`;
    return `<a class="wikilink file" href="${src}" target="_blank" rel="noopener">${alt}</a>`;
  }

  private renderQueryBlock(content: string, env: Env): string {
    if (!this.host.query) throw new Error("queries are not available");
    const opts: Record<string, string> = {};
    const queryLines: string[] = [];
    for (const line of content.split("\n")) {
      const m = /^\s*(columns|sort|limit)\s*:\s*(.*)$/i.exec(line);
      if (m) opts[m[1].toLowerCase()] = m[2].trim();
      else if (line.trim()) queryLines.push(line.trim());
    }
    let notes = this.host.query(queryLines.join(" ")).filter((n) => n.id !== env.noteId);
    const columns = (opts.columns ?? "").split(",").map((c) => c.trim()).filter(Boolean);
    const val = (n: Note, c: string): Value => {
      if (c === "title") return n.title;
      if (c === "tags") return n.tags;
      if (this.host.variables) return this.host.variables.value(n.id, c).value;
      return (n.fields[c] ?? null) as Value;
    };
    if (opts.sort) {
      const [field, dir] = opts.sort.split(/\s+/);
      const sign = /^desc/i.test(dir ?? "") ? -1 : 1;
      notes = [...notes].sort((a, b) => {
        const x = val(a, field);
        const y = val(b, field);
        if (x === y) return 0;
        if (x === null) return 1;
        if (y === null) return -1;
        return sign * (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y)));
      });
    }
    if (opts.limit) notes = notes.slice(0, Number(opts.limit) || notes.length);
    if (!notes.length) return `<div class="query-empty">No notes match <code>${escapeHtml(queryLines.join(" "))}</code></div>\n`;
    const head = `<tr><th>Note</th>${columns.map((c) => `<th>${escapeHtml(humanize(c))}</th>`).join("")}</tr>`;
    const rows = notes
      .map((n) => `<tr><td>${this.renderLink({ target: n.id, label: n.title, embed: false }, env)}</td>${columns.map((c) => `<td>${this.valueHtml(val(n, c), env)}</td>`).join("")}</tr>`)
      .join("\n");
    return `<table class="query-table"><thead>${head}</thead><tbody>\n${rows}\n</tbody></table>\n`;
  }

  private renderDatasetBlock(content: string, format: string, env: Env): string {
    const rows = getCodec(format).parse(content);
    if (!rows.length) return `<div class="query-empty">Empty dataset</div>\n`;
    const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
    const head = `<tr>${cols.map((c) => `<th>${escapeHtml(c)}</th>`).join("")}</tr>`;
    const body = rows.map((r) => `<tr>${cols.map((c) => `<td>${this.valueHtml((r[c] ?? null) as Value, env)}</td>`).join("")}</tr>`).join("\n");
    return `<table class="dataset-table"><thead>${head}</thead><tbody>\n${body}\n</tbody></table>\n`;
  }

  /** Render a value for tables/infobox: note references and [[links]] become links. */
  valueHtml(v: Value | FieldValue, env: Env = this.env()): string {
    if (v === null || v === undefined) return "";
    if (v instanceof NoteValue) {
      const n = this.host.vault.get(v.id);
      return n ? this.renderLink({ target: n.id, label: n.title, embed: false }, env) : escapeHtml(v.id);
    }
    if (Array.isArray(v)) {
      // Unquoted YAML [[X]] arrives as [["X"]].
      if (v.length === 1 && Array.isArray(v[0]) && v[0].length === 1 && typeof v[0][0] === "string") return this.renderLink({ target: v[0][0], embed: false }, env);
      return v.map((x) => this.valueHtml(x as Value, env)).join(", ");
    }
    if (typeof v === "object") return `<code>${escapeHtml(JSON.stringify(v))}</code>`;
    const s = display(v as Value);
    if (s.includes("[[")) return this.md.renderInline(s, env);
    return escapeHtml(s);
  }

  private env(noteId?: string): Env {
    return { noteId, depth: 0, stack: noteId ? [`${noteId}#`] : [], slugs: new Map(), redLinks: new Set(), lineOffset: 0 };
  }

  private renderBody(noteId: string | undefined, body: string, env: Env): string {
    const note = noteId ? this.host.vault.get(noteId) : undefined;
    const clean = stripComments(body);
    const text =
      noteId && this.host.variables && !(note && this.skipVariables?.(note))
        ? this.host.variables.interpolate(noteId, clean, { error: (msg) => ` \`${ERR_MARK}${msg.replace(/[`\uE000\n]/g, "")}\` `.trim() })
        : clean;
    return this.md.render(text, env);
  }

  /** Render arbitrary Markdown (e.g. an editor preview) in the context of a note. */
  renderMarkdown(markdown: string, noteId?: string, lineOffset = 0): string {
    return this.renderBody(noteId, markdown, { ...this.env(noteId), lineOffset });
  }

  render(target: string): RenderedPage | MissingPage {
    const resolved = this.host.vault.resolveDetailed?.(target) ?? (() => {
      const n = this.host.vault.resolve(target);
      return n ? { note: n, via: "id" } : undefined;
    })();
    if (!resolved) {
      const wantedBy = this.host.graph
        .redLinks()
        .filter((r) => r.target.toLowerCase() === target.toLowerCase())
        .flatMap((r) => r.from)
        .map((id) => ({ id, title: this.host.vault.get(id)?.title ?? id }));
      return { exists: false, title: target, wantedBy };
    }
    const note = resolved.note;
    const part = stripTitleHeading(note);
    const env = { ...this.env(note.id), lineOffset: part.line };
    const html = this.renderBody(note.id, part.text, env);
    const toc = note.headings.filter((h) => !(h.level === 1 && h.text.trim() === note.title.trim())).map(({ level, text, slug }) => ({ level, text, slug }));

    const infobox: InfoboxRow[] = [];
    const fieldInfos = this.host.variables?.fields(note.id);
    for (const [key, raw] of Object.entries(note.fields)) {
      if (RESERVED_FIELDS.has(key) || key.startsWith("_")) continue;
      const info = fieldInfos?.find((f) => f.name === key);
      infobox.push({
        key,
        label: humanize(key),
        html: info?.error ? `<span class="var-error">${escapeHtml(info.error)}</span>` : this.valueHtml(info ? info.value : (raw as Value), env),
        computed: info?.computed ?? false,
        ...(info?.error ? { error: info.error } : {}),
      });
    }

    const groups = new Map<string, BacklinkGroup>();
    for (const e of this.host.graph.backlinks(note.id)) {
      const from = this.host.vault.get(e.from);
      if (!from) continue;
      const g = groups.get(e.from) ?? { id: from.id, title: from.title, kinds: [], embed: false };
      if (!g.kinds.includes(e.kind)) g.kinds.push(e.kind);
      g.embed ||= e.embed;
      groups.set(e.from, g);
    }

    return {
      id: note.id,
      title: note.title,
      path: note.path,
      exists: true,
      ...(resolved.via === "alias" ? { redirectedFrom: target } : {}),
      html,
      toc,
      infobox,
      categories: [...note.tags].sort(),
      aliases: note.aliases,
      backlinks: [...groups.values()].sort((a, b) => a.title.localeCompare(b.title)),
      redLinks: [...env.redLinks],
    };
  }
}

/** The title is shown above the note; drop a leading `# Title` that just repeats it. */
function stripTitleHeading(note: Note): { text: string; line: number } {
  const m = /^\s*#\s+(.+?)\s*#*\s*(?:\n|$)/.exec(note.body);
  if (m && m[1].trim() === note.title.trim()) return { text: note.body.slice(m[0].length), line: m[0].split("\n").length - 1 };
  return { text: note.body, line: 0 };
}

/** Drop `%%comments%%` outside code, keeping line breaks so source line numbers stay valid. */
export function stripComments(text: string): string {
  if (!text.includes("%%")) return text;
  const masked = maskCode(text);
  let out = "";
  let last = 0;
  for (const m of masked.matchAll(/%%[\s\S]*?%%/g)) {
    out += text.slice(last, m.index) + m[0].replace(/[^\n]/g, "");
    last = m.index! + m[0].length;
  }
  return out + text.slice(last);
}
