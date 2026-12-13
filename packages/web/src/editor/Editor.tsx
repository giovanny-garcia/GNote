import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { HighlightStyle, indentOnInput, syntaxHighlighting } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { Annotation, Compartment, EditorState, Transaction } from "@codemirror/state";
import { drawSelection, dropCursor, EditorView, keymap, placeholder } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import { useEffect, useRef } from "react";
import { api } from "../api";
import { attempt, cache, useVault } from "../vault";
import { tagCompletion, wikilinkCompletion } from "./complete";
import { joinNoteText, splitNoteText } from "./noteText";
import { livePreview, refreshPreview, type PreviewHost } from "./livePreview";

const highlight = HighlightStyle.define([
  { tag: t.heading, fontWeight: "700", color: "var(--h-color)" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.strong, fontWeight: "700" },
  { tag: t.strikethrough, textDecoration: "line-through" },
  { tag: t.link, color: "var(--link-color)" },
  { tag: t.url, color: "var(--text-faint)" },
  { tag: t.monospace, fontFamily: "var(--font-mono)", class: "cm-inline-code" },
  { tag: t.quote, color: "var(--text-normal)" },
  { tag: [t.processingInstruction, t.meta, t.contentSeparator], color: "var(--text-faint)" },
  { tag: t.comment, color: "var(--text-faint)" },
  { tag: [t.keyword, t.operator], color: "var(--code-keyword)" },
  { tag: [t.string, t.special(t.string)], color: "var(--code-string)" },
  { tag: [t.number, t.bool, t.null, t.atom], color: "var(--code-value)" },
  { tag: [t.function(t.variableName), t.propertyName], color: "var(--code-function)" },
  { tag: [t.typeName, t.className], color: "var(--code-type)" },
]);

/** Most recently focused editor, used by commands such as "Insert template". */
export const activeEditor: { view?: EditorView; noteId?: string } = {};

const syncNoteText = Annotation.define<boolean>();

const basename = (p: string) => p.slice(p.lastIndexOf("/") + 1);

async function insertFiles(view: EditorView, files: File[], pos: number) {
  const links: string[] = [];
  for (const f of files) {
    const res = await attempt(() => api.upload(f));
    if (!res) continue;
    const name = basename(res.path);
    links.push(`![[${cache.files.filter((x) => basename(x) === name).length > 1 ? res.path : name}]]`);
    cache.files = [...cache.files, res.path];
  }
  if (links.length) view.dispatch({ changes: { from: pos, insert: links.join("\n") }, selection: { anchor: pos + links.join("\n").length } });
}

export interface EditorProps {
  noteId: string;
  value: string;
  live: boolean;
  wordWrap: boolean;
  host: PreviewHost;
  onChange(text: string): void;
  onSave(): void;
  onReady?(view: EditorView | undefined): void;
}

export function Editor({ noteId, value, live, wordWrap, host, onChange, onSave, onReady }: EditorProps) {
  const { properties, body } = splitNoteText(value);
  const el = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView>(undefined);
  const mode = useRef(new Compartment());
  const wrapping = useRef(new Compartment());
  const cb = useRef({ onChange, onSave, host, properties });
  cb.current = { onChange, onSave, host, properties };

  useEffect(() => {
    const proxyHost: PreviewHost = {
      resolveNote: (x) => cb.current.host.resolveNote(x),
      resolveFile: (x) => cb.current.host.resolveFile(x),
      openLink: (x, n) => cb.current.host.openLink(x, n),
      openTag: (x) => cb.current.host.openTag(x),
    };
    const v = new EditorView({
      parent: el.current!,
      state: EditorState.create({
        doc: body,
        extensions: [
          history(),
          drawSelection(),
          dropCursor(),
          indentOnInput(),
          closeBrackets(),
          search({ top: true }),
          highlightSelectionMatches(),
          wrapping.current.of(wordWrap ? EditorView.lineWrapping : []),
          markdown({ base: markdownLanguage, codeLanguages: languages }),
          syntaxHighlighting(highlight),
          autocompletion({ override: [wikilinkCompletion, tagCompletion], icons: false }),
          placeholder("Start writing…"),
          keymap.of([
            { key: "Mod-s", run: () => (cb.current.onSave(), true), preventDefault: true },
            ...closeBracketsKeymap,
            ...completionKeymap,
            ...searchKeymap,
            ...historyKeymap,
            ...defaultKeymap,
            indentWithTab,
          ]),
          mode.current.of(livePreview(proxyHost, live)),
          EditorView.updateListener.of((u) => {
            if (u.docChanged && u.transactions.some((tr) => tr.docChanged && !tr.annotation(syncNoteText))) {
              cb.current.onChange(joinNoteText(cb.current.properties, u.state.doc.toString()));
            }
            if (u.focusChanged && u.view.hasFocus) {
              activeEditor.view = u.view;
              activeEditor.noteId = noteId;
            }
          }),
          EditorView.domEventHandlers({
            paste(e, view) {
              const files = [...(e.clipboardData?.files ?? [])];
              if (!files.length) return false;
              e.preventDefault();
              void insertFiles(view, files, view.state.selection.main.head);
              return true;
            },
            drop(e, view) {
              const pos = view.posAtCoords({ x: e.clientX, y: e.clientY }) ?? view.state.selection.main.head;
              const link = e.dataTransfer?.getData("text/x-gnote-link");
              if (link) {
                e.preventDefault();
                view.dispatch({ changes: { from: pos, insert: link }, selection: { anchor: pos + link.length } });
                view.focus();
                return true;
              }
              const files = [...(e.dataTransfer?.files ?? [])];
              if (!files.length) return false;
              e.preventDefault();
              void insertFiles(view, files, pos);
              return true;
            },
          }),
        ],
      }),
    });
    view.current = v;
    activeEditor.view = v;
    activeEditor.noteId = noteId;
    onReady?.(v);
    return () => {
      if (activeEditor.view === v) activeEditor.view = undefined;
      onReady?.(undefined);
      v.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteId]);

  const { notes, tree } = useVault();
  useEffect(() => {
    view.current?.dispatch({ effects: refreshPreview.of(null) });
  }, [notes, tree]);

  useEffect(() => {
    view.current?.dispatch({ effects: mode.current.reconfigure(livePreview(cb.current.host, live)) });
  }, [live]);

  useEffect(() => {
    view.current?.dispatch({ effects: wrapping.current.reconfigure(wordWrap ? EditorView.lineWrapping : []) });
  }, [wordWrap]);

  useEffect(() => {
    const v = view.current;
    if (!v) return;
    const doc = v.state.toText(body);
    if (v.state.doc.eq(doc)) return;
    v.dispatch({
      changes: { from: 0, to: v.state.doc.length, insert: doc },
      selection: { anchor: Math.min(v.state.selection.main.head, doc.length) },
      annotations: [syncNoteText.of(true), Transaction.addToHistory.of(false)],
    });
  }, [body]);

  return (
    <>
      {properties && (
        <details className="note-properties" key={noteId}>
          <summary className="cm-fm-bar">Properties</summary>
          <pre>{properties.trimEnd()}</pre>
        </details>
      )}
      <div className={`editor ${live ? "is-live-preview" : "is-source-mode"}`} ref={el} />
    </>
  );
}
