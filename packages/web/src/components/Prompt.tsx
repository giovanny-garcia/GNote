import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { fuzzy } from "../hooks";

export interface Suggestion<T> { item: T; text: string; note?: string; hotkey?: string; html?: ReactNode }

interface SuggestSpec<T> {
  placeholder: string;
  items: (query: string) => Suggestion<T>[];
  /** Extra row shown when nothing matches exactly (e.g. "Create note"). */
  fallback?: (query: string) => Suggestion<T> | undefined;
  instructions?: [string, string][];
  onChoose(item: T, e: { ctrl: boolean; shift: boolean }, query: string): void;
  onCancel?(): void;
}

type ModalState = { kind: "suggest"; spec: SuggestSpec<unknown> } | { kind: "custom"; render: (close: () => void) => ReactNode } | null;
let modal: ModalState = null;
const subs = new Set<() => void>();
const setModal = (m: ModalState) => {
  modal = m;
  subs.forEach((s) => s());
};
export const closeModal = () => setModal(null);

export function openSuggest<T>(spec: SuggestSpec<T>) {
  setModal({ kind: "suggest", spec: spec as SuggestSpec<unknown> });
}
export function openModal(render: (close: () => void) => ReactNode) {
  setModal({ kind: "custom", render });
}

/** Rank `items` by fuzzy match on `text`. */
export function rank<T>(items: Suggestion<T>[], query: string, limit = 200): Suggestion<T>[] {
  if (!query.trim()) return items.slice(0, limit);
  return items
    .map((s) => ({ s, score: Math.max(fuzzy(query, s.text), s.note ? fuzzy(query, s.note) - 50 : -1) }))
    .filter((x) => x.score >= 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.s);
}

export function promptText(title: string, initial = "", placeholder = ""): Promise<string | undefined> {
  return new Promise((resolve) => {
    openModal((close) => <TextPrompt title={title} initial={initial} placeholder={placeholder} done={(v) => (close(), resolve(v))} />);
  });
}

export function pickFolder(folders: string[], placeholder: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    let chosen = false;
    openSuggest<string>({
      placeholder,
      items: (q) => rank([{ item: "", text: "/", note: "Vault root" }, ...folders.map((f) => ({ item: f, text: f }))], q),
      fallback: (q) => (q.trim() && !folders.includes(q.trim()) ? { item: q.trim().replace(/^\/+|\/+$/g, ""), text: `Create folder “${q.trim()}”` } : undefined),
      onChoose: (f) => {
        chosen = true;
        resolve(f);
      },
      onCancel: () => !chosen && resolve(undefined),
    });
  });
}

function TextPrompt({ title, initial, placeholder, done }: { title: string; initial: string; placeholder: string; done: (v?: string) => void }) {
  const [v, setV] = useState(initial);
  return (
    <div className="modal">
      <div className="modal-title">{title}</div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          done(v.trim() || undefined);
        }}
      >
        <input autoFocus className="modal-input" value={v} placeholder={placeholder} onFocus={(e) => e.target.select()} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === "Escape" && done(undefined)} />
        <div className="modal-buttons">
          <button type="button" onClick={() => done(undefined)}>Cancel</button>
          <button type="submit" className="mod-cta">OK</button>
        </div>
      </form>
    </div>
  );
}

function SuggestModal({ spec }: { spec: SuggestSpec<unknown> }) {
  const [query, setQuery] = useState("");
  const [sel, setSel] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => {
    const r = spec.items(query);
    const fb = spec.fallback?.(query);
    return fb ? [...r, fb] : r;
  }, [spec, query]);
  useEffect(() => setSel(0), [query]);
  useEffect(() => list.current?.children[sel]?.scrollIntoView({ block: "nearest" }), [sel]);
  const choose = (i: number, e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) => {
    const row = rows[i];
    if (!row) return;
    closeModal();
    spec.onChoose(row.item, { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey }, query);
  };
  return (
    <div className="prompt">
      <input
        autoFocus
        className="prompt-input"
        placeholder={spec.placeholder}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || (e.key === "n" && e.ctrlKey)) {
            e.preventDefault();
            setSel((s) => Math.min(rows.length - 1, s + 1));
          } else if (e.key === "ArrowUp" || (e.key === "p" && e.ctrlKey)) {
            e.preventDefault();
            setSel((s) => Math.max(0, s - 1));
          } else if (e.key === "Enter") {
            e.preventDefault();
            if (e.shiftKey && spec.fallback?.(query)) {
              closeModal();
              spec.onChoose(spec.fallback(query)!.item, { ctrl: e.ctrlKey || e.metaKey, shift: true }, query);
            } else choose(sel, e);
          } else if (e.key === "Escape") {
            closeModal();
            spec.onCancel?.();
          }
        }}
      />
      <div className="prompt-results" ref={list}>
        {rows.length === 0 && <div className="suggestion-empty">No results found.</div>}
        {rows.map((r, i) => (
          <div key={i} className={`suggestion-item${i === sel ? " is-selected" : ""}`} onMouseMove={() => setSel(i)} onClick={(e) => choose(i, e)}>
            <div className="suggestion-content">
              <div className="suggestion-title">{r.html ?? r.text}</div>
              {r.note && <div className="suggestion-note">{r.note}</div>}
            </div>
            {r.hotkey && <kbd className="suggestion-hotkey">{r.hotkey}</kbd>}
          </div>
        ))}
      </div>
      {spec.instructions && (
        <div className="prompt-instructions">
          {spec.instructions.map(([k, v]) => (
            <span key={k}>
              <kbd>{k}</kbd> {v}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function ModalHost() {
  const m = useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => modal,
  );
  if (!m) return null;
  const cancel = () => {
    if (m.kind === "suggest") m.spec.onCancel?.();
    closeModal();
  };
  return (
    <div className="modal-container" onMouseDown={(e) => e.target === e.currentTarget && cancel()}>
      {m.kind === "suggest" ? <SuggestModal key={Math.random()} spec={m.spec} /> : m.render(closeModal)}
    </div>
  );
}
