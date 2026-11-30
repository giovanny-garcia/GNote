export interface NoteSummary { id: string; title: string; path: string; tags: string[]; aliases: string[] }
export interface NoteDetail extends NoteSummary { fields: Record<string, unknown>; body: string; raw: string }
export interface TocEntry { level: number; text: string; slug: string }
export interface InfoboxRow { key: string; label: string; html: string; computed: boolean; error?: string }
export interface BacklinkGroup { id: string; title: string; kinds: string[]; embed: boolean }
export interface RenderedPage {
  exists: true; id: string; title: string; path: string; redirectedFrom?: string; html: string;
  toc: TocEntry[]; infobox: InfoboxRow[]; categories: string[]; aliases: string[]; backlinks: BacklinkGroup[]; redLinks: string[];
}
export interface MissingPage { exists: false; title: string; wantedBy: { id: string; title: string }[] }
export interface SearchHit { id: string; title: string; path: string; tags: string[]; score: number; snippet: string }
export interface SearchResult { hits: SearchHit[]; total: number }
export interface Suggestion { id: string; title: string; match: string }
export interface FieldInfo { name: string; raw: unknown; value: unknown; computed: boolean; expression?: string; error?: string }
export interface FlowEdge { from: string; to: string; fields: string[] }
export interface Variables { fields: FieldInfo[]; upstream: FlowEdge[]; downstream: FlowEdge[]; impact: string[] }
export interface GraphData {
  nodes: { id: string; title: string; tags: string[]; missing?: boolean; depth: number }[];
  edges: { from: string; to?: string; target: string; kind: string; embed: boolean }[];
}
export interface Health {
  notes: number; links: number; redLinks: { target: string; from: string[] }[]; orphans: string[];
  variableErrors: { id: string; field?: string; error: string }[]; duplicateTitles: { title: string; ids: string[] }[];
}
export interface ImportPlanItem { action: "create" | "update" | "skip"; title: string; id?: string; path?: string }
export interface Info { root: string; notes: number; codecs: { name: string; extensions: string[] }[]; context?: { root: string | null; managed: boolean } }
export interface FileTree { folders: string[]; notes: { path: string; id: string; title: string }[]; files: string[] }
export interface Connections {
  backlinks: { id: string; title: string; path: string; items: { kind: string; line?: number; context: string }[] }[];
  outgoing: { target: string; kind: string; id?: string; title?: string; file?: string }[];
  mentions: { id: string; title: string; path: string; items: { line: number; context: string }[] }[];
}
export interface VaultSettings {
  dailyFolder: string; dailyFormat: string; dailyTemplate: string; templatesFolder: string; attachmentsFolder: string; newNoteFolder: string; bookmarks: string[];
}
export interface TemplateInfo { id: string; title: string; path: string }

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? res.statusText);
  return data as T;
}

const q = (params: Record<string, string | number | undefined>) =>
  new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)])).toString();
const enc = encodeURIComponent;

export const api = {
  info: () => request<Info>("GET", "/api/info"),
  notes: () => request<NoteSummary[]>("GET", "/api/notes"),
  note: (id: string) => request<NoteDetail>("GET", `/api/notes/${enc(id)}`),
  create: (draft: { title: string; body?: string; tags?: string[]; folder?: string; template?: string }) => request<NoteSummary>("POST", "/api/notes", draft),
  saveRaw: (id: string, raw: string) => request<NoteSummary>("PUT", `/api/notes/${enc(id)}`, { raw }),
  remove: (id: string) => request<void>("DELETE", `/api/notes/${enc(id)}`),
  rename: (id: string, title: string, keepAlias = true) => request<NoteSummary>("POST", `/api/notes/${enc(id)}/rename`, { title, keepAlias }),
  page: (target: string) => request<RenderedPage | MissingPage>("GET", `/api/pages/${enc(target)}`),
  preview: (markdown: string, noteId?: string) => request<{ html: string }>("POST", "/api/preview", { markdown, noteId }),
  moveNote: (id: string, folder: string) => request<NoteSummary>("POST", `/api/notes/${enc(id)}/move`, { folder }),
  toggleTask: (id: string, line: number) => request<{ ok: true }>("POST", `/api/notes/${enc(id)}/tasks`, { line }),
  connections: (id: string) => request<Connections>("GET", `/api/notes/${enc(id)}/connections`),
  tree: () => request<FileTree>("GET", "/api/tree"),
  tags: () => request<{ tag: string; count: number }[]>("GET", "/api/tags"),
  movePath: (from: string, to: string) => request<{ path: string }>("POST", "/api/files/move", { from, to }),
  deleteFile: (path: string) => request<void>("DELETE", `/api/files?${q({ path })}`),
  createFolder: (path: string) => request<{ path: string }>("POST", "/api/folders", { path }),
  deleteFolder: (path: string) => request<void>("DELETE", `/api/folders?${q({ path })}`),
  upload: async (file: File, folder?: string) => {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return request<{ path: string }>("POST", "/api/attachments", { name: file.name || "pasted.png", data: btoa(bin), folder });
  },
  settings: () => request<VaultSettings>("GET", "/api/settings"),
  saveSettings: (patch: Partial<VaultSettings>) => request<VaultSettings>("PUT", "/api/settings", patch),
  daily: (date?: string) => request<NoteSummary>("POST", "/api/daily", { date }),
  templates: () => request<TemplateInfo[]>("GET", "/api/templates"),
  applyTemplate: (id: string, title: string) => request<{ body: string; fields: Record<string, unknown>; tags: string[] }>("POST", `/api/templates/${enc(id)}/apply`, { title }),
  search: (query: string, limit = 50) => request<SearchResult>("GET", `/api/search?${q({ q: query, limit })}`),
  suggest: (prefix: string, limit = 8) => request<Suggestion[]>("GET", `/api/suggest?${q({ q: prefix, limit })}`),
  graph: (id?: string, depth?: number) => request<GraphData>("GET", `/api/graph?${q({ id, depth })}`),
  variables: (id: string) => request<Variables>("GET", `/api/notes/${enc(id)}/variables`),
  evaluate: (noteId: string, expression: string) => request<{ value: unknown; error?: string }>("POST", "/api/evaluate", { noteId, expression }),
  health: () => request<Health>("GET", "/api/health"),
  importFile: (path: string, folder?: string) => request<NoteSummary>("POST", "/api/import-file", { path, folder }),
  previewDataset: (text: string, format: string) =>
    request<{ rows: Record<string, unknown>[]; total: number; columns: string[] }>("POST", "/api/datasets/preview", { text, format }),
  importDataset: (text: string, format: string, options: Record<string, unknown>) => request<ImportPlanItem[]>("POST", "/api/import", { text, format, options }),
  exportUrl: (params: { q?: string; format: string; columns?: string; body?: boolean; raw?: boolean }) =>
    `/api/export?${q({ q: params.q, format: params.format, columns: params.columns, body: params.body ? 1 : undefined, raw: params.raw ? 1 : undefined })}`,
};

export const fileUrl = (path: string) => `/api/files/${path.split("/").map(enc).join("/")}`;

const listeners = new Set<(changed: string[]) => void>();
let source: EventSource | undefined;

/** Run `fn` whenever anything in the vault changes on the server. All subscribers share one SSE connection. */
export function subscribe(fn: (changed: string[]) => void): () => void {
  listeners.add(fn);
  if (!source) {
    source = new EventSource("/api/events");
    source.onmessage = (e) => {
      const changed = (JSON.parse(e.data) as { changed: string[] }).changed;
      for (const l of [...listeners]) l(changed);
    };
  }
  return () => {
    listeners.delete(fn);
    if (!listeners.size) {
      source?.close();
      source = undefined;
    }
  };
}

export function formatValue(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (Array.isArray(v)) return v.map(formatValue).join(", ");
  if (typeof v === "object") return "id" in (v as object) ? `[[${(v as { id: string }).id}]]` : JSON.stringify(v);
  return String(v);
}
