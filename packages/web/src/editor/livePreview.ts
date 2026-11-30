import { syntaxTree } from "@codemirror/language";
import { type EditorState, type Range, StateEffect, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate, WidgetType } from "@codemirror/view";
import { api, fileUrl } from "../api";

/** Dispatch to rebuild decorations after the vault (notes/attachments) changes. */
export const refreshPreview = StateEffect.define<null>();

/** Toggle the collapsed frontmatter bar ↔ raw YAML block. */
export const toggleFrontmatter = StateEffect.define<null>();

const fmExpanded = StateField.define<boolean>({
  create: () => false,
  update: (v, tr) => (tr.effects.some((e) => e.is(toggleFrontmatter)) ? !v : v),
});

/** Frontmatter widgets — block decorations must come from a StateField, not a
 * view plugin, or EditorView construction throws "Block decorations may not be
 * specified via plugins" and the whole pane goes black. */
const fmDecorations = StateField.define<DecorationSet>({
  create: (s) => fmDeco(s),
  update: (v, tr) => {
    if (!tr.docChanged && !tr.effects.some((e) => e.is(toggleFrontmatter))) return v.map(tr.changes);
    return fmDeco(tr.state);
  },
  provide: (f) => EditorView.decorations.from(f),
});

function fmDeco(state: EditorState): DecorationSet {
  const fmEnd = frontmatterEnd(state);
  if (!fmEnd) return Decoration.none;
  if (state.field(fmExpanded)) {
    const out: Range<Decoration>[] = [Decoration.widget({ widget: new FrontmatterWidget(true, ""), side: -1, block: true }).range(0)];
    for (let l = 1; l <= state.doc.lineAt(fmEnd).number; l++) out.push(lineDeco(l === 1 ? "cm-fm cm-fm-start" : "cm-fm").range(state.doc.line(l).from));
    return Decoration.set(out, true);
  }
  return Decoration.set([Decoration.replace({ widget: new FrontmatterWidget(false, frontmatterSummary(state, fmEnd)), block: true }).range(0, fmEnd)]);
}

export interface PreviewHost {
  resolveNote(target: string): boolean;
  resolveFile(target: string): string | undefined;
  openLink(target: string, newTab: boolean): void;
  openTag(tag: string): void;
}

const IMAGE = /\.(png|jpe?g|gif|svg|webp|bmp|avif|ico)$/i;
const hide = Decoration.replace({});
const lineDeco = (cls: string, attrs?: Record<string, string>) => Decoration.line({ class: cls, attributes: attrs });

class CheckboxWidget extends WidgetType {
  constructor(readonly checked: boolean, readonly pos: number) {
    super();
  }
  eq(o: CheckboxWidget) {
    return o.checked === this.checked && o.pos === this.pos;
  }
  toDOM(view: EditorView) {
    const box = document.createElement("input");
    box.type = "checkbox";
    box.className = "task-checkbox";
    box.checked = this.checked;
    box.addEventListener("mousedown", (e) => {
      e.preventDefault();
      view.dispatch({ changes: { from: this.pos + 1, to: this.pos + 2, insert: this.checked ? " " : "x" } });
    });
    return box;
  }
  ignoreEvent() {
    return true;
  }
}

class TextWidget extends WidgetType {
  constructor(readonly text: string, readonly cls: string) {
    super();
  }
  eq(o: TextWidget) {
    return o.text === this.text && o.cls === this.cls;
  }
  toDOM() {
    const s = document.createElement("span");
    s.className = this.cls;
    s.textContent = this.text;
    return s;
  }
}

class HrWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const hr = document.createElement("hr");
    hr.className = "cm-hr";
    return hr;
  }
}

class ImageWidget extends WidgetType {
  constructor(readonly src: string, readonly width?: string) {
    super();
  }
  eq(o: ImageWidget) {
    return o.src === this.src && o.width === this.width;
  }
  toDOM() {
    const img = document.createElement("img");
    img.src = this.src;
    img.className = "cm-embed-image";
    if (this.width) img.style.width = `${this.width}px`;
    return img;
  }
}

/** One-line stand-in for the frontmatter block — click to reveal the raw YAML. */
class FrontmatterWidget extends WidgetType {
  constructor(readonly expanded: boolean, readonly summary: string) {
    super();
  }
  eq(o: FrontmatterWidget) {
    return o.expanded === this.expanded && o.summary === this.summary;
  }
  toDOM(view: EditorView) {
    const el = document.createElement("div");
    el.className = "cm-fm-bar";
    el.textContent = this.expanded ? "▾ properties" : `▸ properties · ${this.summary}`;
    el.title = this.expanded ? "Collapse properties" : "Expand properties (edit frontmatter)";
    el.addEventListener("mousedown", (e) => {
      e.preventDefault();
      view.dispatch({ effects: toggleFrontmatter.of(null) });
    });
    return el;
  }
  ignoreEvent() {
    return true;
  }
}

/** `id, title, status (+2)` — the field names inside a frontmatter block. */
function frontmatterSummary(state: EditorState, fmEnd: number): string {
  const doc = state.doc;
  const keys: string[] = [];
  for (let l = 2; l < doc.lineAt(fmEnd).number && keys.length < 40; l++) {
    const m = /^([\w-]+):/.exec(doc.line(l).text);
    if (m) keys.push(m[1]);
  }
  const shown = keys.slice(0, 5).join(" · ");
  return keys.length ? `${shown}${keys.length > 5 ? ` (+${keys.length - 5})` : ""}` : "empty";
}

class NoteEmbedWidget extends WidgetType {
  constructor(readonly target: string, readonly host: PreviewHost) {
    super();
  }
  eq(o: NoteEmbedWidget) {
    return o.target === this.target;
  }
  toDOM() {
    const box = document.createElement("div");
    box.className = "cm-embed-note transclusion";
    const head = document.createElement("div");
    head.className = "transclusion-source";
    head.textContent = this.target;
    head.addEventListener("mousedown", (e) => {
      e.preventDefault();
      this.host.openLink(this.target, e.ctrlKey || e.metaKey);
    });
    const body = document.createElement("div");
    body.className = "markdown-rendered";
    box.append(head, body);
    const [note, section] = this.target.split("#");
    api.page(note).then(
      (p) => {
        if (!p.exists) {
          body.textContent = `“${note}” does not exist yet.`;
          return;
        }
        head.textContent = section ? `${p.title} › ${section}` : p.title;
        let html = p.html;
        if (section) {
          const tmp = document.createElement("div");
          tmp.innerHTML = p.html;
          const heads = [...tmp.querySelectorAll("h1,h2,h3,h4,h5,h6")];
          const start = heads.find((h) => h.textContent?.trim().toLowerCase() === section.trim().toLowerCase());
          if (start) {
            const level = Number(start.tagName[1]);
            const out: string[] = [];
            for (let n = start.nextElementSibling; n && !(/^H[1-6]$/.test(n.tagName) && Number(n.tagName[1]) <= level); n = n.nextElementSibling) out.push(n.outerHTML);
            html = out.join("");
          }
        }
        body.innerHTML = html;
      },
      () => (body.textContent = "Could not load embed."),
    );
    return box;
  }
  ignoreEvent() {
    return true;
  }
}

function frontmatterEnd(state: EditorState): number {
  const doc = state.doc;
  if (doc.lines < 2 || doc.line(1).text.trimEnd() !== "---") return 0;
  for (let i = 2; i <= Math.min(doc.lines, 500); i++) {
    const t = doc.line(i).text.trimEnd();
    if (t === "---" || t === "...") return doc.line(i).to;
  }
  return 0;
}

const CODE_NODES = new Set(["FencedCode", "InlineCode", "CodeBlock", "CodeText", "CodeInfo"]);
function inCode(state: EditorState, pos: number): boolean {
  for (let n: ReturnType<ReturnType<typeof syntaxTree>["resolveInner"]> | null = syntaxTree(state).resolveInner(pos, 1); n; n = n.parent) if (CODE_NODES.has(n.name)) return true;
  return false;
}

function build(view: EditorView, host: PreviewHost, live: boolean): DecorationSet {
  const { state } = view;
  const doc = state.doc;
  const out: Range<Decoration>[] = [];
  const active = new Set<number>();
  if (view.hasFocus || live)
    for (const r of state.selection.ranges) for (let l = doc.lineAt(r.from).number; l <= doc.lineAt(r.to).number; l++) active.add(l);
  const isActive = (pos: number) => active.has(doc.lineAt(pos).number);
  const rendered = (pos: number) => live && !isActive(pos);

  // Frontmatter lines are decorated by fmDecorations (a StateField — block
  // replaces can't come from this plugin). fmEnd still guards the loops below.
  const fmEnd = frontmatterEnd(state);

  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from,
      to,
      enter: (node) => {
        if (node.name !== "Document" && node.from < fmEnd) return false;
        const name = node.name;
        const m = /^ATXHeading(\d)$/.exec(name) ?? /^SetextHeading(\d)$/.exec(name);
        if (m) {
          out.push(lineDeco(`cm-heading cm-h${m[1]}`).range(doc.lineAt(node.from).from));
          return;
        }
        switch (name) {
          case "HeaderMark": {
            if (node.node.parent?.name.startsWith("ATX") && rendered(node.from)) {
              const end = doc.sliceString(node.to, node.to + 1) === " " ? node.to + 1 : node.to;
              out.push(hide.range(node.from, end));
            }
            return;
          }
          case "EmphasisMark":
          case "StrikethroughMark":
          case "LinkMark":
            if (rendered(node.from) && node.node.parent?.name !== "Image") out.push(hide.range(node.from, node.to));
            return;
          case "CodeMark":
            if (node.node.parent?.name === "InlineCode" && rendered(node.from)) out.push(hide.range(node.from, node.to));
            return;
          case "URL":
          case "LinkTitle":
            if (node.node.parent?.name === "Link" && rendered(node.from)) out.push(hide.range(node.from, node.to));
            return;
          case "Link": {
            const url = node.node.getChild("URL");
            if (url) out.push(Decoration.mark({ class: "cm-md-link", attributes: { "data-href": doc.sliceString(url.from, url.to) } }).range(node.from, node.to));
            return;
          }
          case "HorizontalRule":
            if (rendered(node.from)) out.push(Decoration.replace({ widget: new HrWidget() }).range(node.from, node.to));
            return;
          case "FencedCode": {
            const first = doc.lineAt(node.from).number;
            const last = doc.lineAt(node.to).number;
            for (let l = first; l <= last; l++) out.push(lineDeco(`cm-codeblock${l === first ? " cm-codeblock-begin" : ""}${l === last ? " cm-codeblock-end" : ""}`).range(doc.line(l).from));
            return false;
          }
          case "Blockquote": {
            const first = doc.lineAt(node.from).number;
            const last = doc.lineAt(node.to).number;
            const cm = /^>\s*\[!([\w-]+)\]([+-]?)\s*(.*)$/.exec(doc.line(first).text);
            const attrs = cm ? { "data-callout": cm[1].toLowerCase() } : undefined;
            for (let l = first; l <= last; l++) {
              const line = doc.line(l);
              out.push(lineDeco(cm ? `cm-callout${l === first ? " cm-callout-title" : ""}${l === last ? " cm-callout-end" : ""}` : "cm-quote", attrs).range(line.from));
              if (cm && l === first && rendered(line.from)) {
                const titleStart = line.text.length - cm[3].length;
                const label = cm[3] ? "" : cm[1][0].toUpperCase() + cm[1].slice(1);
                out.push(Decoration.replace({ widget: new TextWidget(label, "cm-callout-label") }).range(line.from, line.from + titleStart));
              }
            }
            return;
          }
          case "QuoteMark":
            if (rendered(node.from) && !(doc.lineAt(node.from).text.match(/^>\s*\[!/) && doc.lineAt(node.from).from === node.from)) {
              const end = doc.sliceString(node.to, node.to + 1) === " " ? node.to + 1 : node.to;
              out.push(hide.range(node.from, end));
            }
            return;
          case "ListMark": {
            const item = node.node.parent;
            const task = item?.getChild("Task")?.getChild("TaskMarker");
            if (task) {
              const checked = /x/i.test(doc.sliceString(task.from, task.to));
              const line = doc.lineAt(node.from);
              if (checked) out.push(Decoration.mark({ class: "cm-task-done" }).range(task.to, line.to));
              if (rendered(node.from)) out.push(Decoration.replace({ widget: new CheckboxWidget(checked, task.from) }).range(node.from, Math.min(line.to, task.to + 1)));
            } else if (rendered(node.from) && item?.parent?.name === "BulletList") {
              out.push(Decoration.replace({ widget: new TextWidget("•", "cm-bullet") }).range(node.from, node.to));
            }
            return;
          }
          case "Table": {
            for (let l = doc.lineAt(node.from).number; l <= doc.lineAt(node.to).number; l++) out.push(lineDeco("cm-table").range(doc.line(l).from));
            return false;
          }
        }
      },
    });

    for (let pos = from; pos <= to; ) {
      const line = doc.lineAt(pos);
      pos = line.to + 1;
      if (line.to <= fmEnd) continue;
      const text = line.text;
      const at = (i: number) => line.from + i;
      for (const mm of text.matchAll(/%%.*?%%/g)) out.push(Decoration.mark({ class: "cm-md-comment" }).range(at(mm.index), at(mm.index + mm[0].length)));
      for (const mm of text.matchAll(/==([^=\n]+)==/g)) {
        const s = at(mm.index);
        if (inCode(state, s)) continue;
        const e = s + mm[0].length;
        out.push(Decoration.mark({ class: "cm-highlight" }).range(s + 2, e - 2));
        if (rendered(s)) out.push(hide.range(s, s + 2), hide.range(e - 2, e));
      }
      for (const mm of text.matchAll(/(?:^|[\s(])#([\p{L}\p{N}_][\p{L}\p{N}_\-/]*)/gu)) {
        if (/^\d+$/.test(mm[1])) continue;
        const s = at(mm.index + mm[0].length - mm[1].length - 1);
        if (inCode(state, s)) continue;
        out.push(Decoration.mark({ class: "cm-tag", attributes: { "data-tag": mm[1] } }).range(s, s + mm[1].length + 1));
      }
      for (const mm of text.matchAll(/(!?)\[\[([^[\]\n]+?)\]\]/g)) {
        const s = at(mm.index);
        if (inCode(state, s)) continue;
        const e = s + mm[0].length;
        const embed = mm[1] === "!";
        const inner = mm[2];
        const pipe = inner.indexOf("|");
        const target = (pipe >= 0 ? inner.slice(0, pipe) : inner).trim();
        const label = pipe >= 0 ? inner.slice(pipe + 1) : undefined;
        const note = target.split("#")[0];
        const file = host.resolveFile(note);
        const exists = !!file || !note || host.resolveNote(note);
        if (embed && rendered(s)) {
          if (file && IMAGE.test(file)) {
            out.push(Decoration.replace({ widget: new ImageWidget(fileUrl(file), label && /^\d+(x\d+)?$/.test(label) ? label.split("x")[0] : undefined) }).range(s, e));
            continue;
          }
          if (!file && exists) {
            out.push(Decoration.replace({ widget: new NoteEmbedWidget(target, host) }).range(s, e));
            continue;
          }
        }
        const textFrom = s + mm[1].length + 2 + (pipe >= 0 ? pipe + 1 : 0);
        const textTo = e - 2;
        const attrs = { "data-target": target };
        if (rendered(s)) {
          out.push(hide.range(s, textFrom), hide.range(textTo, e));
          if (textTo > textFrom) out.push(Decoration.mark({ class: `cm-wikilink${exists ? "" : " is-unresolved"}`, attributes: attrs }).range(textFrom, textTo));
        } else {
          out.push(Decoration.mark({ class: "cm-wikilink-bracket" }).range(s, s + mm[1].length + 2), Decoration.mark({ class: "cm-wikilink-bracket" }).range(textTo, e));
          if (textTo > s + mm[1].length + 2) out.push(Decoration.mark({ class: `cm-wikilink-raw${exists ? "" : " is-unresolved"}`, attributes: attrs }).range(s + mm[1].length + 2, textTo));
        }
      }
    }
  }
  return Decoration.set(out, true);
}

/** Obsidian-style live preview: Markdown syntax is hidden on every line except the ones holding the cursor. */
export function livePreview(host: PreviewHost, live: boolean) {
  const plugin = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = build(view, host, live);
      }
      update(u: ViewUpdate) {
        if (u.docChanged || u.selectionSet || u.viewportChanged || u.focusChanged || u.state.field(fmExpanded) !== u.startState.field(fmExpanded) || syntaxTree(u.startState) !== syntaxTree(u.state) || u.transactions.some((tr) => tr.effects.some((e) => e.is(refreshPreview))))
          this.decorations = build(u.view, host, live);
      }
    },
    { decorations: (v) => v.decorations },
  );
  const clicks = EditorView.domEventHandlers({
    mousedown(e) {
      const el = e.target as HTMLElement;
      const mod = e.ctrlKey || e.metaKey;
      const link = el.closest<HTMLElement>(".cm-wikilink, .cm-wikilink-raw");
      if (link && (mod || link.classList.contains("cm-wikilink")) && e.button === 0) {
        e.preventDefault();
        host.openLink(link.dataset.target!, mod && link.classList.contains("cm-wikilink") ? true : e.shiftKey);
        return true;
      }
      const tag = el.closest<HTMLElement>(".cm-tag");
      if (tag && mod) {
        e.preventDefault();
        host.openTag(tag.dataset.tag!);
        return true;
      }
      const md = el.closest<HTMLElement>(".cm-md-link");
      if (md && mod && e.button === 0) {
        e.preventDefault();
        const href = md.dataset.href!;
        if (/^[a-z][\w+.-]*:/i.test(href)) window.open(href, "_blank", "noopener");
        else host.openLink(decodeURIComponent(href.replace(/\.md$/i, "")), e.shiftKey);
        return true;
      }
      return false;
    },
  });
  return [fmExpanded, fmDecorations, plugin, clicks];
}
