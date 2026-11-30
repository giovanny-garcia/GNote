import type { Completion, CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import type { EditorView } from "@codemirror/view";
import { cache } from "../vault";

const basename = (p: string) => p.slice(p.lastIndexOf("/") + 1);

function closeLink(view: EditorView, text: string, from: number, to: number) {
  const after = view.state.sliceDoc(to, to + 2);
  const insert = after === "]]" ? text : `${text}]]`;
  view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + text.length + 2 } });
}

/** `[[` and `![[` completion over note titles, aliases and (for embeds) attachments. */
export function wikilinkCompletion(ctx: CompletionContext): CompletionResult | null {
  const m = ctx.matchBefore(/!?\[\[[^[\]|#\n]*$/);
  if (!m) return null;
  const embed = m.text.startsWith("!");
  const from = m.from + (embed ? 3 : 2);
  const options: Completion[] = [];
  for (const n of cache.notes) {
    const folder = n.path.includes("/") ? n.path.slice(0, n.path.lastIndexOf("/")) : "";
    options.push({ label: n.title, detail: folder, type: "text", apply: (v, _c, f, t) => closeLink(v, n.title, f, t) });
    for (const a of n.aliases) options.push({ label: a, detail: `→ ${n.title}`, type: "variable", apply: (v, _c, f, t) => closeLink(v, `${n.title}|${a}`, f, t), boost: -1 });
  }
  for (const f of cache.files) options.push({ label: basename(f), detail: f, type: "constant", apply: (v, _c, s, t) => closeLink(v, basename(f), s, t), boost: embed ? 1 : -2 });
  return { from, options, validFor: /^[^[\]|#\n]*$/ };
}

export function tagCompletion(ctx: CompletionContext): CompletionResult | null {
  const m = ctx.matchBefore(/(?:^|[\s(])#[\p{L}\p{N}_\-/]*$/u);
  if (!m) return null;
  const hash = m.text.indexOf("#");
  const bare = m.text.length - hash < 2;
  const lineStart = ctx.state.doc.lineAt(m.from).from === m.from + hash;
  if (bare && lineStart && !ctx.explicit) return null;
  return {
    from: m.from + hash + 1,
    options: cache.tags.map((t) => ({ label: t.tag, detail: String(t.count), type: "keyword" })),
    validFor: /^[\p{L}\p{N}_\-/]*$/u,
  };
}
