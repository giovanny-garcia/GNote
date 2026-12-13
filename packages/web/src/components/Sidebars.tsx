import { useState, type ReactNode } from "react";
import { api, type Connections, type RenderedPage, type SearchResult, type Variables } from "../api";
import { useDebounced, useLive } from "../hooks";
import { Icon } from "../icons";
import { activeTab, open, patch, useLayout, type LeftPanel, type RightPanel } from "../store";
import { findNote, openLink, pending, useVault } from "../vault";
import { FileExplorer } from "./FileExplorer";
import { GraphView } from "./GraphView";

const LEFT: [LeftPanel, string, string][] = [
  ["files", "folder", "Files"],
  ["search", "search", "Search"],
  ["tags", "tag", "Tags"],
  ["bookmarks", "bookmark", "Bookmarks"],
];
const RIGHT: [RightPanel, string, string][] = [
  ["backlinks", "link", "Backlinks"],
  ["outgoing", "arrow-up-right", "Outgoing links"],
  ["outline", "list", "Outline"],
  ["graph", "graph", "Local graph"],
  ["properties", "sigma", "Properties & variables"],
];

export function LeftSidebar() {
  const layout = useLayout();
  return (
    <div className="side-dock mod-left">
      <div className="side-dock-tabs">
        {LEFT.map(([k, icon, label]) => (
          <button key={k} className={`clickable-icon${layout.left === k ? " is-active" : ""}`} title={label} onClick={() => patch({ left: k })}>
            <Icon name={icon} />
          </button>
        ))}
      </div>
      <div className="side-dock-content">
        {layout.left === "files" && <FileExplorer />}
        {layout.left === "search" && <SearchPane />}
        {layout.left === "tags" && <TagsPane />}
        {layout.left === "bookmarks" && <BookmarksPane />}
      </div>
    </div>
  );
}

function SearchPane() {
  const layout = useLayout();
  const q = useDebounced(layout.search, 200);
  const { data } = useLive<SearchResult | undefined>(() => (q.trim() ? api.search(q, 100) : Promise.resolve(undefined)), [q]);
  return (
    <div className="search-pane">
      <input autoFocus type="search" className="search-input" placeholder="Search…  tag:x  links-to:y  is:orphan" value={layout.search} onChange={(e) => patch({ search: e.target.value })} />
      {data && <div className="search-result-count">{data.total} result{data.total === 1 ? "" : "s"}</div>}
      <div className="search-results">
        {data?.hits.map((h) => (
          <div key={h.id} className="search-result" onClick={(e) => open({ type: "note", id: h.id }, e.ctrlKey || e.metaKey ? "tab" : "current")}>
            <div className="search-result-title">{h.title}</div>
            <div className="search-result-path">{h.path}</div>
            {h.snippet && <div className="search-result-snippet">{h.snippet}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}

function TagsPane() {
  const { tags } = useVault();
  const [sortByCount, setSort] = useState(true);
  const list = [...tags].sort((a, b) => (sortByCount ? b.count - a.count : 0) || a.tag.localeCompare(b.tag));
  return (
    <div className="tags-pane">
      <div className="nav-header">
        <button className="clickable-icon" title="Toggle sort" onClick={() => setSort((s) => !s)}>{sortByCount ? "#↓" : "A↓"}</button>
      </div>
      {list.length === 0 && <div className="pane-empty">No tags yet. Add <code>#tag</code> to a note.</div>}
      {list.map((t) => (
        <div key={t.tag} className="tag-pane-tag" onClick={() => patch({ left: "search", search: `tag:${t.tag}` })}>
          <span className="tag-pane-tag-text">#{t.tag}</span>
          <span className="tag-pane-tag-count">{t.count}</span>
        </div>
      ))}
    </div>
  );
}

function BookmarksPane() {
  const { settings, notes } = useVault();
  return (
    <div className="bookmarks-pane">
      {settings.bookmarks.length === 0 && <div className="pane-empty">No bookmarks. Use the bookmark icon in a note's header.</div>}
      {settings.bookmarks.map((id) => {
        const n = notes.find((x) => x.id === id);
        return (
          <div key={id} className={`tree-item-self${n ? "" : " is-unresolved"}`} onClick={(e) => open({ type: "note", id }, e.ctrlKey || e.metaKey ? "tab" : "current")}>
            <Icon name="bookmark" size={14} /> <span className="tree-item-inner">{n?.title ?? id}</span>
          </div>
        );
      })}
    </div>
  );
}

export function RightSidebar() {
  const layout = useLayout();
  const view = activeTab(layout).view;
  useVault();
  const id = view.type === "note" ? findNote(view.id)?.id ?? view.id : undefined;
  return (
    <div className="side-dock mod-right">
      <div className="side-dock-tabs">
        {RIGHT.map(([k, icon, label]) => (
          <button key={k} className={`clickable-icon${layout.right === k ? " is-active" : ""}`} title={label} onClick={() => patch({ right: k })}>
            <Icon name={icon} />
          </button>
        ))}
        <button
          className="clickable-icon right-sidebar-collapse"
          title="Collapse right sidebar"
          onClick={() => {
            patch({ rightOpen: false });
            document.getElementById("right-sidebar-toggle")?.focus();
          }}
        >
          <Icon name="chevron-right" />
        </button>
      </div>
      <div className="side-dock-content">
        {!id ? (
          <div className="pane-empty">No note is open.</div>
        ) : layout.right === "backlinks" ? (
          <BacklinksPane id={id} />
        ) : layout.right === "outgoing" ? (
          <OutgoingPane id={id} />
        ) : layout.right === "outline" ? (
          <OutlinePane id={id} />
        ) : layout.right === "graph" ? (
          <GraphView key={id} center={id} compact />
        ) : (
          <PropertiesPane id={id} />
        )}
      </div>
    </div>
  );
}

function Context({ text, term }: { text: string; term?: string }) {
  if (!term) return <>{text}</>;
  const i = text.toLowerCase().indexOf(term.toLowerCase());
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark>{text.slice(i, i + term.length)}</mark>
      {text.slice(i + term.length)}
    </>
  );
}

function BacklinksPane({ id }: { id: string }) {
  const { data } = useLive<Connections>(() => api.connections(id), [id]);
  const { notes } = useVault();
  const [showMentions, setShowMentions] = useState(true);
  if (!data) return <div className="pane-empty">Loading…</div>;
  const me = notes.find((n) => n.id === id);
  const go = (nid: string, e: React.MouseEvent) => open({ type: "note", id: nid }, e.ctrlKey || e.metaKey ? "tab" : "current");
  return (
    <div className="backlink-pane">
      <div className="tree-item-self is-heading">Linked mentions <span className="tree-item-flair">{data.backlinks.length}</span></div>
      {data.backlinks.length === 0 && <div className="pane-empty">No backlinks found.</div>}
      {data.backlinks.map((b) => (
        <div key={b.id} className="search-result">
          <div className="search-result-title" onClick={(e) => go(b.id, e)}>{b.title}</div>
          {b.items.filter((it, i, all) => all.findIndex((x) => x.context === it.context) === i).map((it, i) => (
            <div key={i} className="search-result-snippet" onClick={(e) => go(b.id, e)}>
              {it.kind !== "body" && <span className="badge">{it.kind}</span>} <Context text={it.context} term={me?.title} />
            </div>
          ))}
        </div>
      ))}
      <div className="tree-item-self is-heading is-clickable" onClick={() => setShowMentions((s) => !s)}>
        <Icon name={showMentions ? "chevron-down" : "chevron-right"} size={14} /> Unlinked mentions <span className="tree-item-flair">{data.mentions.length}</span>
      </div>
      {showMentions &&
        data.mentions.map((m) => (
          <div key={m.id} className="search-result">
            <div className="search-result-title" onClick={(e) => go(m.id, e)}>{m.title}</div>
            {m.items.map((it, i) => (
              <div key={i} className="search-result-snippet" onClick={(e) => go(m.id, e)}>
                <Context text={it.context} term={me?.title} />
              </div>
            ))}
          </div>
        ))}
    </div>
  );
}

function OutgoingPane({ id }: { id: string }) {
  const { data } = useLive<Connections>(() => api.connections(id), [id]);
  if (!data) return <div className="pane-empty">Loading…</div>;
  const seen = new Set<string>();
  const links = data.outgoing.filter((l) => {
    const k = l.id ?? l.file ?? l.target.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return (
    <div>
      <div className="tree-item-self is-heading">Links <span className="tree-item-flair">{links.length}</span></div>
      {links.length === 0 && <div className="pane-empty">No outgoing links.</div>}
      {links.map((l, i) => (
        <div
          key={i}
          className={`tree-item-self${l.id || l.file ? "" : " is-unresolved"}`}
          title={l.kind !== "body" ? `via field “${l.kind}”` : undefined}
          onClick={(e) => void (l.id ? open({ type: "note", id: l.id }, e.ctrlKey ? "tab" : "current") : l.file ? open({ type: "file", path: l.file }) : openLink(l.target))}
        >
          <Icon name={l.file ? "image" : "file"} size={14} /> <span className="tree-item-inner">{l.title ?? l.file ?? l.target}</span>
          {l.kind !== "body" && <span className="tree-item-flair">{l.kind}</span>}
        </div>
      ))}
    </div>
  );
}

function OutlinePane({ id }: { id: string }) {
  const { data } = useLive<RenderedPage | undefined>(() => api.page(id).then((p) => (p.exists ? p : undefined)), [id]);
  if (!data) return <div className="pane-empty">Loading…</div>;
  if (!data.toc.length) return <div className="pane-empty">No headings in this note.</div>;
  const min = Math.min(...data.toc.map((t) => t.level));
  return (
    <div className="outline">
      {data.toc.map((t, i) => (
        <div
          key={i}
          className="tree-item-self outline-heading"
          style={{ paddingLeft: 8 + (t.level - min) * 16 }}
          onClick={() => {
            pending.reveal = undefined;
            window.dispatchEvent(new CustomEvent("gnote:heading", { detail: t.text }));
          }}
        >
          {t.text}
        </div>
      ))}
    </div>
  );
}

function PropertiesPane({ id }: { id: string }) {
  const { data } = useLive<Variables>(() => api.variables(id), [id]);
  const [expr, setExpr] = useState("");
  const [result, setResult] = useState<{ value: unknown; error?: string }>();
  const link = (nid: string) => (
    <a key={nid} className="internal-link" onClick={() => open({ type: "note", id: nid })}>{findNote(nid)?.title ?? nid}</a>
  );
  const propertyValue = (v: unknown): ReactNode => {
    if (v === null || v === undefined) return "";
    if (Array.isArray(v)) return v.map((x, i) => <span key={i}>{i ? ", " : ""}{propertyValue(x)}</span>);
    if (typeof v === "object" && "id" in v) return link(String((v as { id: unknown }).id));
    return String(v);
  };
  if (!data) return <div className="pane-empty">Loading…</div>;
  const fields = data.fields.filter((f) => !["id", "title"].includes(f.name));
  return (
    <div className="properties-pane">
      <div className="tree-item-self is-heading">Properties</div>
      {fields.length === 0 && <div className="pane-empty">No properties.</div>}
      {fields.map((f) => (
        <div key={f.name} className={`metadata-property${f.computed ? " is-computed" : ""}`}>
          <div className="metadata-key">{f.computed && <span className="fx" title={f.expression}>ƒ</span>}{f.name}</div>
          <div className={`metadata-value${f.error ? " var-error" : ""}`} title={f.expression}>{f.error ?? propertyValue(f.value)}</div>
        </div>
      ))}
      {(data.upstream.length > 0 || data.downstream.length > 0) && <div className="tree-item-self is-heading">Variable flow</div>}
      {data.upstream.length > 0 && <p className="flow">Reads from: {data.upstream.map((e, i) => <span key={e.from}>{i ? ", " : ""}{link(e.from)} <span className="muted">({e.fields.join(", ")})</span></span>)}</p>}
      {data.downstream.length > 0 && <p className="flow">Read by: {data.downstream.map((e, i) => <span key={e.to}>{i ? ", " : ""}{link(e.to)} <span className="muted">({e.fields.join(", ")})</span></span>)}</p>}
      {data.impact.length > 0 && <p className="flow">Changing this affects: {data.impact.map((nid, i) => <span key={nid}>{i ? ", " : ""}{link(nid)}</span>)}</p>}
      <form
        className="eval"
        onSubmit={async (e) => {
          e.preventDefault();
          if (expr.trim()) setResult(await api.evaluate(id, expr));
        }}
      >
        <input placeholder="Evaluate, e.g. round(cost * 1.2)" value={expr} onChange={(e) => setExpr(e.target.value)} />
      </form>
      {result && <pre className={result.error ? "var-error" : ""}>{result.error ?? JSON.stringify(result.value, null, 2)}</pre>}
    </div>
  );
}
