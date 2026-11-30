import { useState } from "react";
import { NoteLink } from "../components/Views";
import { api, type ImportPlanItem } from "../api";
import { useLive } from "../hooks";

export function DatasetsPage() {
  return (
    <div className="page-content">
      <h1>Datasets</h1>
      <p className="muted">
        Turn tables into notes (one note per row) and notes back into tables. Formats can be swapped freely: CSV, TSV, JSON, JSONL, YAML and Markdown tables.
      </p>
      <ImportPanel />
      <ExportPanel />
    </div>
  );
}

function ImportPanel() {
  const { data: info } = useLive(api.info, []);
  const [text, setText] = useState("");
  const [format, setFormat] = useState("csv");
  const [opts, setOpts] = useState({ title: "", key: "", links: "", tags: "", folder: "", body: "" });
  const [preview, setPreview] = useState<{ rows: Record<string, unknown>[]; total: number; columns: string[] }>();
  const [plan, setPlan] = useState<{ items: ImportPlanItem[]; dry: boolean }>();
  const [error, setError] = useState<string>();

  const list = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);
  const options = () => ({
    title: opts.title || undefined,
    key: opts.key || undefined,
    links: opts.links ? list(opts.links) : undefined,
    tags: opts.tags ? list(opts.tags) : undefined,
    folder: opts.folder || undefined,
    body: opts.body || undefined,
  });
  const run = async (fn: () => Promise<void>) => {
    setError(undefined);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const onFile = async (f: File) => {
    setText(await f.text());
    const ext = f.name.split(".").pop()?.toLowerCase() ?? "";
    const codec = info?.codecs.find((c) => c.extensions.includes(`.${ext}`));
    if (codec) setFormat(codec.name);
    setPreview(undefined);
    setPlan(undefined);
  };
  const field = (k: keyof typeof opts, label: string, ph: string) => (
    <label>
      {label}
      <input value={opts[k]} placeholder={ph} onChange={(e) => setOpts({ ...opts, [k]: e.target.value })} />
    </label>
  );

  return (
    <section className="panel wide">
      <h2>Import</h2>
      <div className="row">
        <input type="file" accept=".csv,.tsv,.json,.jsonl,.ndjson,.yaml,.yml,.md" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
        <label>
          Format{" "}
          <select value={format} onChange={(e) => setFormat(e.target.value)}>
            {(info?.codecs ?? [{ name: "csv" }]).map((c) => <option key={c.name}>{c.name}</option>)}
          </select>
        </label>
      </div>
      <textarea className="dataset-input" placeholder={"…or paste data here\ntag,type,loop\nFT-101,Flow transmitter,Cooling Loop"} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="grid">
        {field("title", "Title column / template", "{{tag}} {{type}}")}
        {field("key", "Upsert key column", "tag")}
        {field("links", "Columns to link", "loop, owner")}
        {field("tags", "Tags", "instrument")}
        {field("folder", "Folder", "instruments")}
        {field("body", "Body template", "Installed in [[{{loop}}]].")}
      </div>
      <div className="row">
        <button className="btn" disabled={!text} onClick={() => run(async () => setPreview(await api.previewDataset(text, format)))}>Preview rows</button>
        <button className="btn" disabled={!text} onClick={() => run(async () => setPlan({ items: await api.importDataset(text, format, { ...options(), dryRun: true }), dry: true }))}>Dry run</button>
        <button className="btn primary" disabled={!text} onClick={() => run(async () => setPlan({ items: await api.importDataset(text, format, options()), dry: false }))}>Import</button>
      </div>
      {error && <div className="error">{error}</div>}
      {preview && (
        <div className="scroll">
          <p className="muted">{preview.total} rows · columns: {preview.columns.join(", ")}</p>
          <table className="list">
            <thead><tr>{preview.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
            <tbody>{preview.rows.slice(0, 10).map((r, i) => <tr key={i}>{preview.columns.map((c) => <td key={c}>{String(r[c] ?? "")}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}
      {plan && (
        <div>
          <p>
            <b>{plan.dry ? "Dry run:" : "Done:"}</b> {["create", "update", "skip"].map((a) => `${plan.items.filter((p) => p.action === a).length} ${a}`).join(" · ")}
          </p>
          <ul>
            {plan.items.map((p, i) => (
              <li key={i}>
                <span className={`badge ${p.action}`}>{p.action}</span>{" "}
                {p.id && !plan.dry ? <NoteLink id={p.id}>{p.title}</NoteLink> : p.title}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function ExportPanel() {
  const { data: info } = useLive(api.info, []);
  const [q, setQ] = useState("tag:component");
  const [format, setFormat] = useState("csv");
  const [columns, setColumns] = useState("");
  const [body, setBody] = useState(false);
  const [raw, setRaw] = useState(false);
  const [out, setOut] = useState<string>();
  const url = api.exportUrl({ q, format, columns: columns || undefined, body, raw });
  return (
    <section className="panel wide">
      <h2>Export</h2>
      <div className="grid">
        <label>Query<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="empty = all notes" /></label>
        <label>
          Format
          <select value={format} onChange={(e) => setFormat(e.target.value)}>
            {(info?.codecs ?? [{ name: "csv" }]).map((c) => <option key={c.name}>{c.name}</option>)}
          </select>
        </label>
        <label>Columns<input value={columns} onChange={(e) => setColumns(e.target.value)} placeholder="title, cost, shaft_kw" /></label>
      </div>
      <div className="row">
        <label><input type="checkbox" checked={body} onChange={(e) => setBody(e.target.checked)} /> include body</label>
        <label><input type="checkbox" checked={raw} onChange={(e) => setRaw(e.target.checked)} /> raw expressions (instead of computed values)</label>
      </div>
      <div className="row">
        <button className="btn" onClick={async () => setOut(await (await fetch(url)).text())}>Preview</button>
        <a className="btn primary" href={url} download>Download</a>
      </div>
      {out !== undefined && <pre className="code-out">{out}</pre>}
    </section>
  );
}
