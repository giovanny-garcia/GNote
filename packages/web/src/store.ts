import { useSyncExternalStore } from "react";

export type View =
  | { type: "empty" }
  | { type: "note"; id: string; heading?: string }
  | { type: "file"; path: string }
  | { type: "graph" }
  | { type: "datasets" }
  | { type: "health" };

export type Mode = "edit" | "reading";
export interface Tab { key: string; view: View; mode: Mode; back: View[]; forward: View[] }
export interface Pane { key: string; tabs: Tab[]; active: number }
export type LeftPanel = "files" | "search" | "tags" | "bookmarks";
export type RightPanel = "backlinks" | "outgoing" | "outline" | "graph" | "properties";

export interface Layout {
  panes: Pane[];
  activePane: number;
  left: LeftPanel;
  right: RightPanel;
  leftOpen: boolean;
  rightOpen: boolean;
  theme: "dark" | "light";
  livePreview: boolean;
  wordWrap: boolean;
  readableWidth: boolean;
  expanded: string[];
  search: string;
}

const KEY = "gnote.layout.v1";
let uid = Date.now();
const key = () => (uid++).toString(36);
const newTab = (view: View = { type: "empty" }, mode: Mode = "edit"): Tab => ({ key: key(), view, mode, back: [], forward: [] });
const newPane = (tab = newTab()): Pane => ({ key: key(), tabs: [tab], active: 0 });

function initial(): Layout {
  const base: Layout = {
    panes: [newPane()],
    activePane: 0,
    left: "files",
    right: "backlinks",
    leftOpen: true,
    rightOpen: true,
    theme: matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark",
    livePreview: true,
    wordWrap: true,
    readableWidth: true,
    expanded: [],
    search: "",
  };
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Layout> | null;
    if (saved?.panes?.length) Object.assign(base, saved);
  } catch {
    /* ignore corrupt layout */
  }
  base.activePane = Math.min(base.activePane, base.panes.length - 1);
  return base;
}

let state: Layout = initial();
const subs = new Set<() => void>();

export function getLayout(): Layout {
  return state;
}

export function setLayout(fn: (s: Layout) => Layout) {
  state = fn(state);
  localStorage.setItem(KEY, JSON.stringify(state));
  syncUrl();
  for (const s of subs) s();
}

export function useLayout(): Layout {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => state,
  );
}

export function activeTab(s: Layout = state): Tab {
  const p = s.panes[s.activePane];
  return p.tabs[p.active];
}

export const viewUrl = (v: View) =>
  v.type === "note" ? `/note/${encodeURIComponent(v.id)}` : v.type === "file" ? `/file/${v.path.split("/").map(encodeURIComponent).join("/")}` : v.type === "empty" ? "/" : `/${v.type}`;

function syncUrl() {
  const url = viewUrl(activeTab().view);
  if (location.pathname !== url) history.replaceState(null, "", url);
}

export function viewFromUrl(path = location.pathname): View | undefined {
  const m = /^\/(note|file|graph|datasets|health)(?:\/(.+))?$/.exec(path);
  if (!m) return undefined;
  if (m[1] === "note" && m[2]) return { type: "note", id: decodeURIComponent(m[2]) };
  if (m[1] === "file" && m[2]) return { type: "file", path: m[2].split("/").map(decodeURIComponent).join("/") };
  if (m[1] === "graph" || m[1] === "datasets" || m[1] === "health") return { type: m[1] };
  return undefined;
}

const sameView = (a: View, b: View) => viewUrl(a) === viewUrl(b);

function updateTab(s: Layout, pane: number, fn: (t: Tab) => Tab): Layout {
  const panes = s.panes.map((p, i) => (i === pane ? { ...p, tabs: p.tabs.map((t, j) => (j === p.active ? fn(t) : t)) } : p));
  return { ...s, panes };
}

export type OpenTarget = "current" | "tab" | "split";

/** Open a view in the active tab (with history), a new tab, or a new split pane. Focuses an existing tab showing it. */
export function open(view: View, where: OpenTarget = "current", mode?: Mode) {
  setLayout((s) => {
    if (where === "split") {
      const panes = [...s.panes];
      panes.splice(s.activePane + 1, 0, newPane(newTab(view, mode ?? activeTab(s).mode)));
      return { ...s, panes, activePane: s.activePane + 1 };
    }
    const pane = s.panes[s.activePane];
    if (where === "tab") {
      const tabs = [...pane.tabs, newTab(view, mode)];
      return { ...s, panes: s.panes.map((p, i) => (i === s.activePane ? { ...p, tabs, active: tabs.length - 1 } : p)) };
    }
    const cur = pane.tabs[pane.active];
    if (sameView(cur.view, view) && view.type !== "note") return mode ? updateTab(s, s.activePane, (t) => ({ ...t, mode })) : s;
    return updateTab(s, s.activePane, (t) => ({
      ...t,
      view,
      mode: mode ?? t.mode,
      back: sameView(t.view, view) || t.view.type === "empty" ? t.back : [...t.back.slice(-49), t.view],
      forward: sameView(t.view, view) ? t.forward : [],
    }));
  });
}

export function go(dir: -1 | 1) {
  setLayout((s) =>
    updateTab(s, s.activePane, (t) => {
      const from = dir < 0 ? t.back : t.forward;
      if (!from.length) return t;
      const view = from[from.length - 1];
      return dir < 0
        ? { ...t, view, back: t.back.slice(0, -1), forward: [...t.forward, t.view] }
        : { ...t, view, forward: t.forward.slice(0, -1), back: [...t.back, t.view] };
    }),
  );
}

export function setMode(mode: Mode | ((m: Mode) => Mode), pane = state.activePane) {
  setLayout((s) => updateTab(s, pane, (t) => ({ ...t, mode: typeof mode === "function" ? mode(t.mode) : mode })));
}

export function focusTab(pane: number, tab: number) {
  setLayout((s) => ({ ...s, activePane: pane, panes: s.panes.map((p, i) => (i === pane ? { ...p, active: tab } : p)) }));
}

export function closeTab(pane = state.activePane, tab = state.panes[pane].active) {
  setLayout((s) => {
    const p = s.panes[pane];
    const tabs = p.tabs.filter((_, i) => i !== tab);
    if (!tabs.length) {
      if (s.panes.length > 1) {
        const panes = s.panes.filter((_, i) => i !== pane);
        return { ...s, panes, activePane: Math.min(s.activePane >= pane ? Math.max(0, s.activePane - 1) : s.activePane, panes.length - 1) };
      }
      tabs.push(newTab());
    }
    const active = Math.min(tab < p.active || p.active >= tabs.length ? p.active - 1 : p.active, tabs.length - 1);
    return { ...s, panes: s.panes.map((x, i) => (i === pane ? { ...x, tabs, active: Math.max(0, active) } : x)) };
  });
}

/** Replace views that point at a note/file that no longer exists or moved. */
export function retarget(match: (v: View) => View | null) {
  setLayout((s) => ({
    ...s,
    panes: s.panes.map((p) => ({ ...p, tabs: p.tabs.map((t) => ({ ...t, view: match(t.view) ?? t.view })) })),
  }));
}

export function patch(p: Partial<Layout>) {
  setLayout((s) => ({ ...s, ...p }));
}

export function toggleExpanded(folder: string, force?: boolean) {
  setLayout((s) => {
    const has = s.expanded.includes(folder);
    const want = force ?? !has;
    if (want === has) return s;
    return { ...s, expanded: want ? [...s.expanded, folder] : s.expanded.filter((f) => f !== folder) };
  });
}
