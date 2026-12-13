import { EditorView } from "@codemirror/view";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, subscribe, type NoteDetail, type RenderedPage } from "../api";
import { Editor } from "../editor/Editor";
import type { PreviewHost } from "../editor/livePreview";
import { startsWithNoteTitle } from "../editor/noteText";
import { Icon } from "../icons";
import { go, open, patch, retarget, setMode, useLayout, type Tab } from "../store";
import { attempt, findFile, findNote, notice, openLink, pending, toggleBookmark, useVault } from "../vault";
import { showMenu } from "./Menu";
import { pickFolder } from "./Prompt";

const slug = (s: string) => s.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "");

export function useLinkHost(): PreviewHost {
  return useMemo(
    () => ({
      resolveNote: (t) => !!findNote(t),
      resolveFile: (t) => findFile(t),
      openLink: (t, newTab) => void openLink(t, newTab ? "tab" : "current"),
      openTag: (tag) => patch({ left: "search", leftOpen: true, search: `tag:${tag}` }),
    }),
    [],
  );
}

export function NoteView({ tab, pane, active }: { tab: Tab; pane: number; active: boolean }) {
  const target = tab.view.type === "note" ? tab.view.id : "";
  const layout = useLayout();
  const vault = useVault();
  const [note, setNote] = useState<NoteDetail | null>();
  const [, setText] = useState("");
  const [title, setTitle] = useState("");
  const saved = useRef("");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const latest = useRef("");
  const editor = useRef<EditorView>(undefined);
  const titleRef = useRef<HTMLInputElement>(null);
  const renaming = useRef(false);
  const host = useLinkHost();

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    timer.current = undefined;
    if (!note || latest.current === saved.current) return;
    const raw = latest.current;
    const prev = saved.current;
    saved.current = raw;
    const n = await attempt(() => api.saveRaw(note.id, raw));
    if (!n) {
      // Save failed: keep the buffer dirty and retry rather than losing the edits.
      saved.current = prev;
      timer.current = setTimeout(() => void flush(), 2000);
    }
  }, [note]);

  const load = useCallback(async () => {
    try {
      const n = await api.note(target);
      setNote(n);
      setTitle(n.title);
      if (latest.current === saved.current && n.raw !== latest.current) {
        saved.current = latest.current = n.raw;
        setText(n.raw);
      }
      if (n.id !== target) retarget((v) => (v.type === "note" && v.id === target ? { ...v, id: n.id } : null));
    } catch {
      setNote(null);
    }
  }, [target]);

  useEffect(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
    // Save pending edits to the note being left before resetting the buffer.
    if (note && latest.current !== saved.current) void attempt(() => api.saveRaw(note.id, latest.current));
    latest.current = "";
    saved.current = "";
    setNote(undefined);
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);
  useEffect(() => subscribe((changed) => (!changed.length || changed.includes(note?.id ?? target)) && void load()), [load, note?.id, target]);
  useEffect(() => () => void flush(), [flush]);

  useEffect(() => {
    if (note && pending.focusTitle === note.id && titleRef.current) {
      pending.focusTitle = undefined;
      titleRef.current.focus();
      titleRef.current.select();
    }
  }, [note]);

  const reading = tab.mode === "reading";
  const page = useReadingPage(reading || !!(tab.view.type === "note" && tab.view.heading) ? note?.id : undefined);

  const revealHeading = useCallback(
    (heading: string) => {
      const h = slug(heading);
      if (reading) {
        const el = [...document.querySelectorAll<HTMLElement>(`[data-pane="${pane}"] .markdown-rendered :is(h1,h2,h3,h4,h5,h6)`)].find((x) => slug(x.textContent ?? "") === h || x.id === heading);
        el?.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
      const v = editor.current;
      if (!v) return;
      for (let i = 1; i <= v.state.doc.lines; i++) {
        const line = v.state.doc.line(i);
        const m = /^#{1,6}\s+(.*?)\s*#*\s*$/.exec(line.text);
        if (m && slug(m[1]) === h) {
          v.dispatch({ selection: { anchor: line.to }, effects: EditorView.scrollIntoView(line.from, { y: "start", yMargin: 60 }) });
          v.focus();
          return;
        }
      }
    },
    [reading, pane],
  );

  useEffect(() => {
    if (!active) return;
    const on = (e: Event) => revealHeading((e as CustomEvent<string>).detail);
    window.addEventListener("gnote:heading", on);
    return () => window.removeEventListener("gnote:heading", on);
  }, [active, revealHeading]);

  useEffect(() => {
    if (note && pending.reveal?.id === note.id && pending.reveal.heading) {
      const h = pending.reveal.heading;
      pending.reveal = undefined;
      setTimeout(() => revealHeading(h), 120);
    }
  }, [note, page, revealHeading]);

  if (note === undefined) return <div className="view-content muted center">Loading…</div>;
  if (note === null)
    return (
      <div className="view-content empty-state">
        <div className="empty-state-title">“{target}” doesn't exist</div>
        <button className="mod-cta" onClick={() => void openLink(target)}>Create note</button>
      </div>
    );

  const folder = note.path.includes("/") ? note.path.slice(0, note.path.lastIndexOf("/")) : "";
  const bookmarked = vault.settings.bookmarks.includes(note.id);

  const rename = async () => {
    const t = title.trim();
    if (!t || t === note.title) return setTitle(note.title);
    if (renaming.current) return;
    renaming.current = true;
    try {
      await flush();
      const n = await attempt(() => api.rename(note.id, t, false));
      if (!n) setTitle(note.title);
    } finally {
      renaming.current = false;
    }
  };
  const remove = async () => {
    if (!confirm(`Delete “${note.title}”? Links to it will become unresolved.`)) return;
    clearTimeout(timer.current);
    timer.current = undefined;
    await attempt(() => api.remove(note.id));
    retarget((v) => (v.type === "note" && v.id === note.id ? { type: "empty" } : null));
  };
  const move = async () => {
    const dest = await pickFolder(vault.tree.folders, `Move “${note.title}” to…`);
    if (dest === undefined) return;
    await flush();
    await attempt(() => api.moveNote(note.id, dest));
  };
  const more = (e: React.MouseEvent) =>
    showMenu(e, [
      { label: bookmarked ? "Remove bookmark" : "Bookmark", action: () => void toggleBookmark(note.id) },
      { label: "Open in new tab", action: () => open({ type: "note", id: note.id }, "tab") },
      { label: "Split right", action: () => open({ type: "note", id: note.id }, "split") },
      { label: "Open local graph", action: () => patch({ right: "graph", rightOpen: true }) },
      "-",
      { label: "Rename…", action: () => titleRef.current?.focus() },
      { label: "Move file to…", action: () => void move() },
      { label: "Copy wikilink", action: () => void navigator.clipboard.writeText(`[[${note.title}]]`).then(() => notice("Copied")) },
      "-",
      { label: "Delete file", danger: true, action: () => void remove() },
    ]);

  const titleInToolbar = !reading && startsWithNoteTitle(note.body, note.title);
  const titleInput = (
    <input
      ref={titleRef}
      className="inline-title"
      aria-label="Note title"
      value={title}
      spellCheck={false}
      onChange={(e) => setTitle(e.target.value)}
      onBlur={() => void rename()}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          if (editor.current) editor.current.focus();
          else e.currentTarget.blur();
        }
        if (e.key === "Escape") {
          setTitle(note.title);
          e.currentTarget.blur();
        }
      }}
    />
  );

  return (
    <div className="view">
      <div className={`view-header${titleInToolbar ? " has-toolbar-title" : ""}`}>
        <div className="view-header-nav">
          <button className="clickable-icon" disabled={!tab.back.length} onClick={() => go(-1)} title="Navigate back"><Icon name="arrow-left" /></button>
          <button className="clickable-icon" disabled={!tab.forward.length} onClick={() => go(1)} title="Navigate forward"><Icon name="arrow-right" /></button>
        </div>
        <div className="view-header-title">
          {folder && <span className="view-header-breadcrumb">{folder.split("/").join(" / ")} / </span>}
          {titleInToolbar ? titleInput : <span>{note.title}</span>}
        </div>
        <div className="view-actions">
          <button
            className="clickable-icon"
            title={reading ? "Edit (Ctrl+E)" : "Reading view (Ctrl+E)"}
            onClick={() => {
              void flush();
              setMode(reading ? "edit" : "reading", pane);
            }}
          >
            <Icon name={reading ? "pencil" : "book"} />
          </button>
          <button
            className={`clickable-icon word-wrap-toggle${layout.wordWrap ? " is-active" : ""}`}
            aria-pressed={layout.wordWrap}
            onClick={() => patch({ wordWrap: !layout.wordWrap })}
          >
            Word wrap
          </button>
          <button className={`clickable-icon${bookmarked ? " is-active" : ""}`} title="Bookmark" onClick={() => void toggleBookmark(note.id)}><Icon name="bookmark" /></button>
          <button className="clickable-icon" title="More options" onClick={more}><Icon name="more" /></button>
        </div>
      </div>
      <div className={`view-content markdown-view${reading ? " is-reading" : ""}${layout.readableWidth ? " is-readable" : ""}${layout.wordWrap ? "" : " is-unwrapped"}`}>
        <div className="markdown-sizer">
          {!titleInToolbar && titleInput}
          {reading ? (
            <ReadingView page={page} noteId={note.id} />
          ) : (
            <Editor
              noteId={note.id}
              value={latest.current}
              live={layout.livePreview}
              wordWrap={layout.wordWrap}
              host={host}
              onReady={(v) => (editor.current = v)}
              onChange={(raw) => {
                latest.current = raw;
                clearTimeout(timer.current);
                timer.current = setTimeout(() => void flush(), 600);
              }}
              onSave={() => void flush()}
            />
          )}
        </div>
      </div>
    </div>
  );
}

function useReadingPage(id: string | undefined): RenderedPage | undefined {
  const [page, setPage] = useState<RenderedPage>();
  useEffect(() => {
    if (!id) return;
    let alive = true;
    const run = () => api.page(id).then((p) => alive && p.exists && setPage(p), () => undefined);
    run();
    const off = subscribe(run);
    return () => {
      alive = false;
      off();
    };
  }, [id]);
  return id ? page : undefined;
}

export function ReadingView({ page, noteId }: { page?: RenderedPage; noteId: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useRenderedLinks(ref, noteId);
  if (!page) return <div className="muted">Loading…</div>;
  const props = page.infobox;
  return (
    <div ref={ref}>
      {props.length > 0 && (
        <div className="metadata-container">
          <div className="metadata-title">Properties</div>
          {props.map((r) => (
            <div key={r.key} className={`metadata-property${r.computed ? " is-computed" : ""}`}>
              <div className="metadata-key">{r.computed ? <span className="fx" title="Computed variable">ƒ</span> : null}{r.label}</div>
              <div className="metadata-value" dangerouslySetInnerHTML={{ __html: r.html }} />
            </div>
          ))}
        </div>
      )}
      {page.aliases.length > 0 && <div className="note-aliases">Also known as {page.aliases.join(", ")}</div>}
      <div className="markdown-rendered" dangerouslySetInnerHTML={{ __html: page.html }} />
    </div>
  );
}

/** Clicks on server-rendered HTML: wikilinks, red links, tags, task checkboxes. */
export function useRenderedLinks(ref: React.RefObject<HTMLElement | null>, noteId?: string) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onClick = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      const box = t.closest<HTMLInputElement>("input.task-checkbox");
      if (box) {
        const id = box.dataset.noteId ?? noteId;
        const line = Number(box.dataset.line);
        if (id && Number.isFinite(line)) void attempt(() => api.toggleTask(id, line));
        return;
      }
      const a = t.closest<HTMLAnchorElement>("a");
      if (!a) return;
      const where = e.ctrlKey || e.metaKey || e.button === 1 ? "tab" : e.shiftKey ? "split" : "current";
      if (a.classList.contains("tag")) {
        e.preventDefault();
        patch({ left: "search", leftOpen: true, search: `tag:${a.dataset.tag}` });
        return;
      }
      if (a.classList.contains("new")) {
        e.preventDefault();
        void openLink(a.title.replace(/ \(page does not exist\)$/, ""), where);
        return;
      }
      if (a.dataset.file) {
        e.preventDefault();
        open({ type: "file", path: a.dataset.file }, where);
        return;
      }
      const href = a.getAttribute("href") ?? "";
      if (a.dataset.noteId) {
        e.preventDefault();
        const heading = href.includes("#") ? decodeURIComponent(href.slice(href.indexOf("#") + 1)) : undefined;
        if (heading) pending.reveal = { id: a.dataset.noteId, heading };
        open({ type: "note", id: a.dataset.noteId }, where);
        return;
      }
      if (href.startsWith("#")) {
        e.preventDefault();
        el.querySelector(`[id="${CSS.escape(decodeURIComponent(href.slice(1)))}"]`)?.scrollIntoView({ behavior: "smooth" });
        return;
      }
      if (/^https?:/i.test(href)) {
        a.target = "_blank";
        a.rel = "noopener";
      }
    };
    el.addEventListener("click", onClick);
    return () => el.removeEventListener("click", onClick);
  });
}
