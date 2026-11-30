import { api } from "../api";
import { activeEditor } from "../editor/Editor";
import { activeTab, closeTab, getLayout, go, open, patch, setMode } from "../store";
import { attempt, cache, createNote, findNote, notice, openDaily, openLink, toggleBookmark } from "../vault";
import { openModal, openSuggest, pickFolder, rank, type Suggestion } from "./Prompt";
import { SettingsModal } from "./Views";

export interface Command { id: string; name: string; hotkeys?: string[]; run(): void; when?: () => boolean }

const currentNote = () => {
  const v = activeTab().view;
  return v.type === "note" ? findNote(v.id) : undefined;
};

export function quickSwitcher() {
  const items: Suggestion<{ kind: "note" | "file" | "create"; id: string }>[] = [
    ...cache.notes.map((n) => ({ item: { kind: "note" as const, id: n.id }, text: n.title, note: [n.path, ...n.aliases].join(" · ") })),
    ...cache.files.map((f) => ({ item: { kind: "file" as const, id: f }, text: f.split("/").pop()!, note: f })),
  ];
  openSuggest({
    placeholder: "Find or create a note…",
    items: (q) => rank(items, q, 100),
    fallback: (q) => (q.trim() && !cache.notes.some((n) => n.title.toLowerCase() === q.trim().toLowerCase()) ? { item: { kind: "create", id: q.trim() }, text: `Create “${q.trim()}”`, hotkey: "Shift ↵" } : undefined),
    instructions: [["↑↓", "to navigate"], ["↵", "to open"], ["Ctrl ↵", "new tab"], ["Shift ↵", "to create"], ["Esc", "to dismiss"]],
    onChoose: (it, e) => {
      const where = e.ctrl ? "tab" : "current";
      if (it.kind === "note") open({ type: "note", id: it.id }, where);
      else if (it.kind === "file") open({ type: "file", path: it.id }, where);
      else void createNote({ title: it.id, where, focusTitle: false });
    },
  });
}

async function chooseTemplate(placeholder: string): Promise<string | undefined> {
  const list = await attempt(() => api.templates());
  if (!list) return;
  if (!list.length) {
    notice(`No templates yet. Add notes to the “${cache.settings.templatesFolder}” folder.`);
    return;
  }
  return new Promise((resolve) => {
    let done = false;
    openSuggest({
      placeholder,
      items: (q) => rank(list.map((t) => ({ item: t.id, text: t.title, note: t.path })), q),
      onChoose: (id) => {
        done = true;
        resolve(id);
      },
      onCancel: () => !done && resolve(undefined),
    });
  });
}

async function insertTemplate() {
  const view = activeEditor.view;
  const note = currentNote();
  if (!view || !note || activeTab().mode !== "edit") return notice("Open a note in editing mode first.");
  const id = await chooseTemplate("Insert template…");
  if (!id) return;
  const t = await attempt(() => api.applyTemplate(id, note.title));
  if (!t) return;
  const pos = view.state.selection.main.head;
  view.dispatch({ changes: { from: pos, insert: t.body }, selection: { anchor: pos + t.body.length } });
  view.focus();
}

function insertText(make: () => string) {
  const view = activeEditor.view;
  if (!view) return;
  const text = make();
  const r = view.state.selection.main;
  view.dispatch({ changes: { from: r.from, to: r.to, insert: text }, selection: { anchor: r.from + text.length } });
  view.focus();
}

const pad = (n: number) => String(n).padStart(2, "0");

export const commands: Command[] = [
  { id: "switcher", name: "Quick switcher: Open quick switcher", hotkeys: ["Mod+O"], run: quickSwitcher },
  { id: "palette", name: "Command palette: Open command palette", hotkeys: ["Mod+P"], run: () => commandPalette() },
  { id: "new-note", name: "Create new note", hotkeys: ["Alt+N", "Mod+N"], run: () => void createNote() },
  { id: "new-note-tab", name: "Create new note in new tab", run: () => void createNote({ where: "tab" }) },
  { id: "new-from-template", name: "Templates: Create new note from template", run: async () => {
      const id = await chooseTemplate("New note from template…");
      if (id) await createNote({ template: id });
    } },
  { id: "insert-template", name: "Templates: Insert template", hotkeys: ["Alt+Shift+T"], run: () => void insertTemplate() },
  { id: "insert-date", name: "Templates: Insert current date", run: () => insertText(() => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }) },
  { id: "insert-time", name: "Templates: Insert current time", run: () => insertText(() => { const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; }) },
  { id: "daily", name: "Daily notes: Open today's daily note", hotkeys: ["Alt+D"], run: () => void openDaily() },
  { id: "toggle-mode", name: "Toggle reading view", hotkeys: ["Mod+E"], run: () => setMode((m) => (m === "edit" ? "reading" : "edit")) },
  { id: "toggle-live", name: "Toggle live preview/source mode", run: () => patch({ livePreview: !getLayout().livePreview }) },
  { id: "graph", name: "Graph view: Open graph view", hotkeys: ["Mod+G"], run: () => open({ type: "graph" }) },
  { id: "local-graph", name: "Graph view: Open local graph", run: () => patch({ right: "graph", rightOpen: true }) },
  { id: "search", name: "Search: Search in all files", hotkeys: ["Mod+Shift+F"], run: () => patch({ left: "search", leftOpen: true }) },
  { id: "files", name: "Files: Show file explorer", hotkeys: ["Mod+Shift+E"], run: () => patch({ left: "files", leftOpen: true }) },
  { id: "tags", name: "Tags: Show tags", run: () => patch({ left: "tags", leftOpen: true }) },
  { id: "bookmarks", name: "Bookmarks: Show bookmarks", run: () => patch({ left: "bookmarks", leftOpen: true }) },
  { id: "bookmark", name: "Bookmarks: Bookmark current note", when: () => !!currentNote(), run: () => void toggleBookmark(currentNote()!.id) },
  { id: "backlinks", name: "Backlinks: Show backlinks", run: () => patch({ right: "backlinks", rightOpen: true }) },
  { id: "outline", name: "Outline: Show outline", run: () => patch({ right: "outline", rightOpen: true }) },
  { id: "left", name: "Toggle left sidebar", hotkeys: ["Mod+Shift+L"], run: () => patch({ leftOpen: !getLayout().leftOpen }) },
  { id: "right", name: "Toggle right sidebar", hotkeys: ["Mod+Shift+R"], run: () => patch({ rightOpen: !getLayout().rightOpen }) },
  { id: "back", name: "Navigate back", hotkeys: ["Mod+Alt+ArrowLeft", "Alt+ArrowLeft"], run: () => go(-1) },
  { id: "forward", name: "Navigate forward", hotkeys: ["Mod+Alt+ArrowRight", "Alt+ArrowRight"], run: () => go(1) },
  { id: "new-tab", name: "New tab", hotkeys: ["Alt+T", "Mod+T"], run: () => open({ type: "empty" }, "tab") },
  { id: "close-tab", name: "Close current tab", hotkeys: ["Alt+W", "Mod+W"], run: () => closeTab() },
  { id: "split", name: "Split right", hotkeys: ["Mod+\\"], run: () => open(activeTab().view, "split") },
  { id: "rename", name: "Rename file", when: () => !!currentNote(), run: () => (document.querySelector<HTMLInputElement>(".workspace-pane.is-active .inline-title")?.focus()) },
  { id: "move", name: "Move current file to another folder", when: () => !!currentNote(), run: async () => {
      const n = currentNote()!;
      const folder = await pickFolder((await api.tree()).folders, `Move “${n.title}” to…`);
      if (folder !== undefined) await attempt(() => api.moveNote(n.id, folder));
    } },
  { id: "delete", name: "Delete current file", when: () => !!currentNote(), run: async () => {
      const n = currentNote()!;
      if (confirm(`Delete “${n.title}”?`)) await attempt(() => api.remove(n.id));
    } },
  { id: "random", name: "Random note: Open random note", run: () => { const n = cache.notes[Math.floor(Math.random() * cache.notes.length)]; if (n) open({ type: "note", id: n.id }); } },
  { id: "theme", name: "Toggle dark/light mode", run: () => patch({ theme: getLayout().theme === "dark" ? "light" : "dark" }) },
  { id: "settings", name: "Open settings", hotkeys: ["Mod+,"], run: () => openModal((close) => <SettingsModal close={close} />) },
  { id: "datasets", name: "Datasets: Import / export tables", run: () => open({ type: "datasets" }) },
  { id: "health", name: "Vault health: Show unresolved links, orphans and variable errors", run: () => open({ type: "health" }) },
  { id: "follow", name: "Follow link under cursor", hotkeys: ["Alt+Enter"], run: () => {
      const v = activeEditor.view;
      if (!v) return;
      const pos = v.state.selection.main.head;
      const line = v.state.doc.lineAt(pos);
      for (const m of line.text.matchAll(/!?\[\[([^[\]\n]+?)\]\]/g)) {
        const s = line.from + m.index;
        if (pos >= s && pos <= s + m[0].length) return void openLink(m[1].split("|")[0].trim());
      }
    } },
];

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
export const showHotkey = (h: string) => h.replace("Mod", isMac ? "⌘" : "Ctrl").replace("ArrowLeft", "←").replace("ArrowRight", "→").replace(/\+/g, " ");

export function matches(h: string, e: KeyboardEvent): boolean {
  const parts = h.split("+");
  const key = parts.pop()!.toLowerCase();
  const mod = parts.includes("Mod");
  if (mod !== (isMac ? e.metaKey : e.ctrlKey)) return false;
  if (parts.includes("Shift") !== e.shiftKey || parts.includes("Alt") !== e.altKey) return false;
  const k = e.key.toLowerCase();
  const code = e.code.startsWith("Key") ? e.code.slice(3).toLowerCase() : e.code === "Backslash" ? "\\" : e.code === "Comma" ? "," : e.code.toLowerCase();
  return k === key || code === key;
}

const recent: string[] = JSON.parse(localStorage.getItem("gnote.recent-commands") ?? "[]");

export function commandPalette() {
  const available = commands.filter((c) => !c.when || c.when());
  const ordered = [...available].sort((a, b) => {
    const ra = recent.indexOf(a.id);
    const rb = recent.indexOf(b.id);
    return (ra < 0 ? 999 : ra) - (rb < 0 ? 999 : rb);
  });
  openSuggest<Command>({
    placeholder: "Type a command…",
    items: (q) => rank(ordered.map((c) => ({ item: c, text: c.name, hotkey: c.hotkeys?.[0] && showHotkey(c.hotkeys[0]) })), q),
    instructions: [["↑↓", "to navigate"], ["↵", "to use"], ["Esc", "to dismiss"]],
    onChoose: (c) => {
      const i = recent.indexOf(c.id);
      if (i >= 0) recent.splice(i, 1);
      recent.unshift(c.id);
      localStorage.setItem("gnote.recent-commands", JSON.stringify(recent.slice(0, 10)));
      c.run();
    },
  });
}

export function onGlobalKey(e: KeyboardEvent) {
  if (document.querySelector(".modal-container")) return;
  for (const c of commands)
    if (c.hotkeys?.some((h) => matches(h, e)) && (!c.when || c.when())) {
      e.preventDefault();
      e.stopPropagation();
      c.run();
      return;
    }
}
