import type { ReactNode } from "react";
import { NoteLink } from "../components/Views";
import { api } from "../api";
import { useLive } from "../hooks";

export function HealthPage() {
  const { data: h } = useLive(api.health, []);
  if (!h) return <div className="page-content muted">Loading…</div>;
  const note = (id: string) => <NoteLink key={id} id={id}>{id}</NoteLink>;
  const join = (els: ReactNode[]) => els.flatMap((e, i) => (i ? [", ", e] : [e]));
  return (
    <div className="page-content">
      <h1>Vault health</h1>
      <div className="stats">
        <div><b>{h.notes}</b>notes</div>
        <div><b>{h.links}</b>links</div>
        <div className={h.redLinks.length ? "warn" : ""}><b>{h.redLinks.length}</b>wanted pages</div>
        <div className={h.orphans.length ? "warn" : ""}><b>{h.orphans.length}</b>orphans</div>
        <div className={h.variableErrors.length ? "bad" : ""}><b>{h.variableErrors.length}</b>variable errors</div>
      </div>
      <h2>Wanted pages (red links)</h2>
      {h.redLinks.length === 0 ? <p className="muted">None.</p> : (
        <ul>
          {h.redLinks.map((r) => (
            <li key={r.target}>
              <NoteLink className="wikilink new" id={r.target}>{r.target}</NoteLink> ← {join(r.from.map(note))}
            </li>
          ))}
        </ul>
      )}
      <h2>Orphans</h2>
      <p>{h.orphans.length ? join(h.orphans.map(note)) : <span className="muted">None.</span>}</p>
      <h2>Variable errors</h2>
      {h.variableErrors.length === 0 ? <p className="muted">None.</p> : (
        <ul>{h.variableErrors.map((e, i) => <li key={i}>{note(e.id)}{e.field && <code>.{e.field}</code>}: <span className="var-error">{e.error}</span></li>)}</ul>
      )}
      <h2>Duplicate titles</h2>
      {h.duplicateTitles.length === 0 ? <p className="muted">None.</p> : (
        <ul>{h.duplicateTitles.map((d) => <li key={d.title}>{d.title}: {join(d.ids.map(note))}</li>)}</ul>
      )}
    </div>
  );
}
