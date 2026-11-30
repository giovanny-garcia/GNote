import { createContext, useContext, useEffect, useSyncExternalStore, type ReactNode } from "react";
import { api, type FileTree, type NoteSummary, type VaultSettings } from "./api";
import { useLive } from "./hooks";
import { focusTab, getLayout, open, patch, type OpenTarget, type View } from "./store";

export interface VaultState {
  notes: NoteSummary[];
  tree: FileTree;
  settings: VaultSettings;
  tags: { tag: string; count: number }[];
  root: string;
}

const EMPTY: VaultState = {
  notes: [],
  tree: { folders: [], notes: [], files: [] },
  settings: { dailyFolder: "journal", dailyFormat: "YYYY-MM-DD", dailyTemplate: "", templatesFolder: "templates", attachmentsFolder: "attachments", newNoteFolder: "", bookmarks: [] },
  tags: [],
  root: "",
};

/** Latest vault snapshot, readable outside React (editor completions, commands). */
export const cache: { notes: NoteSummary[]; files: string[]; tags: { tag: string; count: number }[]; settings: VaultSettings } = {
  notes: [],
  files: [],
  tags: [],
  settings: EMPTY.settings,
};

const Ctx = createContext<VaultState>(EMPTY);
export const useVault = () => useContext(Ctx);

export function VaultProvider({ children }: { children: ReactNode }) {
  const { data } = useLive(async (): Promise<VaultState> => {
    const [notes, tree, settings, tags, info] = await Promise.all([api.notes(), api.tree(), api.settings(), api.tags(), api.info()]);
    return { notes, tree, settings, tags, root: info.root };
  }, []);
  const value = data ?? EMPTY;
  useEffect(() => {
    cache.notes = value.notes;
    cache.files = value.tree.files;
    cache.tags = value.tags;
    cache.settings = value.settings;
  }, [value]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

const norm = (s: string) => s.trim().toLowerCase();

export function findNote(target: string): NoteSummary | undefined {
  const t = norm(target.split("#")[0]);
  return (
    cache.notes.find((n) => norm(n.id) === t) ??
    cache.notes.find((n) => norm(n.title) === t) ??
    cache.notes.find((n) => n.aliases.some((a) => norm(a) === t)) ??
    cache.notes.find((n) => norm(n.path.replace(/\.md$/i, "")) === t || norm(n.path.replace(/\.md$/i, "").split("/").pop()!) === t)
  );
}

export function findFile(target: string): string | undefined {
  const t = norm(target);
  if (!/\.[a-z0-9]{1,5}$/i.test(t) || t.endsWith(".md")) return undefined;
  return cache.files.find((f) => norm(f) === t) ?? cache.files.find((f) => norm(f.split("/").pop()!) === t.split("/").pop());
}

export function uniqueTitle(base = "Untitled"): string {
  const taken = new Set(cache.notes.map((n) => norm(n.title)));
  if (!taken.has(norm(base))) return base;
  for (let i = 1; ; i++) if (!taken.has(norm(`${base} ${i}`))) return `${base} ${i}`;
}

// --- notices -------------------------------------------------------------
let notices: { id: number; text: string }[] = [];
const noticeSubs = new Set<() => void>();
export function notice(text: string) {
  const id = Date.now() + Math.random();
  notices = [...notices, { id, text }];
  noticeSubs.forEach((s) => s());
  setTimeout(() => {
    notices = notices.filter((n) => n.id !== id);
    noticeSubs.forEach((s) => s());
  }, 4000);
}
export function useNotices() {
  return useSyncExternalStore(
    (cb) => {
      noticeSubs.add(cb);
      return () => noticeSubs.delete(cb);
    },
    () => notices,
  );
}

export async function attempt<T>(fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch (e) {
    notice((e as Error).message);
    return undefined;
  }
}

// --- actions -------------------------------------------------------------
/** Note id whose inline title should be focused once its view mounts. */
export const pending: { focusTitle?: string; reveal?: { id: string; line?: number; heading?: string } } = {};

export async function createNote(opts: { title?: string; folder?: string; template?: string; where?: OpenTarget; focusTitle?: boolean } = {}) {
  const title = opts.title?.trim() || uniqueTitle();
  const n = await attempt(() => api.create({ title, folder: opts.folder ?? (cache.settings.newNoteFolder || undefined), template: opts.template }));
  if (!n) return;
  cache.notes = [...cache.notes, n];
  if (opts.focusTitle ?? !opts.title) pending.focusTitle = n.id;
  open({ type: "note", id: n.id }, opts.where ?? "current", "edit");
  return n;
}

/** Open a link target: an existing note, an attachment, or create the note (Obsidian's click-to-create). */
export async function openLink(target: string, where: OpenTarget = "current") {
  const [name, heading] = target.split("#");
  if (!name && heading) {
    window.dispatchEvent(new CustomEvent("gnote:heading", { detail: heading }));
    return;
  }
  const file = findFile(name);
  if (file) return open({ type: "file", path: file }, where);
  const n = findNote(name);
  if (n) {
    if (heading) pending.reveal = { id: n.id, heading };
    return open({ type: "note", id: n.id, heading }, where);
  }
  await createNote({ title: name, where, focusTitle: false });
}

/** Import an external .md file into the vault and open its note (the "Open with GNote" bridge target). */
export async function openExternalFile(path: string, where: OpenTarget = "tab") {
  const n = await attempt(() => api.importFile(path));
  if (!n) return;
  if (!cache.notes.some((x) => x.id === n.id)) cache.notes = [...cache.notes, n];
  const l = getLayout();
  for (let p = 0; p < l.panes.length; p++) {
    const t = l.panes[p].tabs.findIndex((tab) => tab.view.type === "note" && tab.view.id === n.id);
    if (t >= 0) {
      patch({ activePane: p });
      focusTab(p, t);
      return;
    }
  }
  open({ type: "note", id: n.id }, where);
}

export async function openDaily(where: OpenTarget = "current") {
  const d = new Date();
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const n = await attempt(() => api.daily(date));
  if (n) open({ type: "note", id: n.id }, where, "edit");
}

export async function toggleBookmark(id: string) {
  const b = cache.settings.bookmarks;
  await attempt(() => api.saveSettings({ bookmarks: b.includes(id) ? b.filter((x) => x !== id) : [...b, id] }));
}

export function viewTitle(v: View, notes: NoteSummary[]): string {
  switch (v.type) {
    case "note":
      return notes.find((n) => n.id === v.id)?.title ?? v.id;
    case "file":
      return v.path.split("/").pop()!;
    case "graph":
      return "Graph view";
    case "datasets":
      return "Datasets";
    case "health":
      return "Vault health";
    default:
      return "New tab";
  }
}
