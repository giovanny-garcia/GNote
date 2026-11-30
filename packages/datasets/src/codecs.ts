import { parse as parseCsv } from "csv-parse/sync";
import { stringify as stringifyCsv } from "csv-stringify/sync";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import type { FieldValue } from "@gnote/core";

/** The interchange format every codec reads and writes: a list of flat-ish records. */
export type Row = Record<string, FieldValue>;

export interface Codec {
  name: string;
  extensions: string[];
  mediaType: string;
  parse(text: string): Row[];
  stringify(rows: Row[], opts?: { columns?: string[] }): string;
}

/** CSV cells are strings; recover numbers, booleans, nulls and JSON lists/objects. */
export function coerce(v: string): FieldValue {
  const s = v.trim();
  if (s === "") return null;
  if (/^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s) && !/^-?0\d/.test(s)) return Number(s);
  if (/^(true|false)$/i.test(s)) return s.toLowerCase() === "true";
  if (/^null$/i.test(s)) return null;
  if ((s.startsWith("[") && s.endsWith("]") && !s.startsWith("[[")) || (s.startsWith("{") && s.endsWith("}"))) {
    try {
      return JSON.parse(s) as FieldValue;
    } catch {
      /* not JSON */
    }
  }
  return v;
}

export function columnsOf(rows: Row[]): string[] {
  const cols: string[] = [];
  const seen = new Set<string>();
  for (const r of rows) for (const k of Object.keys(r)) if (!seen.has(k)) seen.add(k), cols.push(k);
  return cols;
}

function cell(v: FieldValue | undefined): string {
  if (v == null) return "";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

function safeKeys(row: Record<string, unknown>): Row {
  const out: Row = {};
  for (const [k, v] of Object.entries(row)) if (k !== "__proto__" && k !== "constructor" && k !== "prototype") out[k] = v as FieldValue;
  return out;
}

function delimited(name: string, delimiter: string, ext: string[], mediaType: string): Codec {
  return {
    name,
    extensions: ext,
    mediaType,
    parse(text) {
      const records = parseCsv(text.replace(/^\uFEFF/, ""), {
        columns: true,
        delimiter,
        skip_empty_lines: true,
        relax_column_count: true,
        trim: false,
        bom: true,
      }) as Record<string, string>[];
      return records.map((r) => safeKeys(Object.fromEntries(Object.entries(r).map(([k, v]) => [k.trim(), coerce(v ?? "")]))));
    },
    stringify(rows, opts) {
      const columns = opts?.columns ?? columnsOf(rows);
      return stringifyCsv(
        rows.map((r) => columns.map((c) => cell(r[c]))),
        { header: true, columns, delimiter },
      );
    },
  };
}

export const csv = delimited("csv", ",", [".csv"], "text/csv");
export const tsv = delimited("tsv", "\t", [".tsv", ".tab"], "text/tab-separated-values");

export const json: Codec = {
  name: "json",
  extensions: [".json"],
  mediaType: "application/json",
  parse(text) {
    const data = JSON.parse(text);
    const list = Array.isArray(data) ? data : Array.isArray(data?.rows) ? data.rows : Array.isArray(data?.data) ? data.data : [data];
    return list.filter((r: unknown) => r && typeof r === "object").map(safeKeys);
  },
  stringify(rows, opts) {
    return JSON.stringify(opts?.columns ? rows.map((r) => pick(r, opts.columns!)) : rows, null, 2) + "\n";
  },
};

export const jsonl: Codec = {
  name: "jsonl",
  extensions: [".jsonl", ".ndjson"],
  mediaType: "application/x-ndjson",
  parse(text) {
    return text
      .split(/\r?\n/)
      .filter((l) => l.trim())
      .map((l) => safeKeys(JSON.parse(l)));
  },
  stringify(rows, opts) {
    return rows.map((r) => JSON.stringify(opts?.columns ? pick(r, opts.columns) : r)).join("\n") + "\n";
  },
};

export const yaml: Codec = {
  name: "yaml",
  extensions: [".yaml", ".yml"],
  mediaType: "application/yaml",
  parse(text) {
    const data = parseYaml(text);
    const list = Array.isArray(data) ? data : Array.isArray(data?.rows) ? data.rows : [data];
    return list.filter((r: unknown) => r && typeof r === "object").map(safeKeys);
  },
  stringify(rows, opts) {
    return stringifyYaml(opts?.columns ? rows.map((r) => pick(r, opts.columns!)) : rows, { lineWidth: 0 });
  },
};

export const markdown: Codec = {
  name: "markdown",
  extensions: [".md", ".markdown"],
  mediaType: "text/markdown",
  parse(text) {
    const lines = text.split(/\r?\n/).filter((l) => /^\s*\|.*\|\s*$/.test(l));
    if (lines.length < 2) return [];
    const split = (l: string) =>
      l
        .trim()
        .replace(/^\||\|$/g, "")
        .split(/(?<!\\)\|/)
        .map((c) => c.trim().replace(/\\\|/g, "|"));
    const header = split(lines[0]);
    const body = lines.slice(1).filter((l) => !/^\s*\|[\s:\-|]+\|\s*$/.test(l));
    return body.map((l) => {
      const cells = split(l);
      return safeKeys(Object.fromEntries(header.map((h, i) => [h, coerce(cells[i] ?? "")])));
    });
  },
  stringify(rows, opts) {
    const columns = opts?.columns ?? columnsOf(rows);
    const esc = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");
    return [
      `| ${columns.map(esc).join(" | ")} |`,
      `| ${columns.map(() => "---").join(" | ")} |`,
      ...rows.map((r) => `| ${columns.map((c) => esc(cell(r[c]))).join(" | ")} |`),
    ].join("\n") + "\n";
  },
};

function pick(r: Row, cols: string[]): Row {
  return Object.fromEntries(cols.map((c) => [c, r[c] ?? null]));
}

const registry = new Map<string, Codec>();

/** Add or replace a codec (e.g. XLSX, Parquet) at runtime. */
export function registerCodec(codec: Codec): void {
  registry.set(codec.name, codec);
}

export function codecs(): Codec[] {
  return [...registry.values()];
}

/** Look up a codec by name (`csv`), extension (`.csv`) or file name (`data.csv`). */
export function getCodec(nameOrFile: string): Codec {
  const key = nameOrFile.toLowerCase();
  const byName = registry.get(key);
  if (byName) return byName;
  const ext = key.includes(".") ? key.slice(key.lastIndexOf(".")) : `.${key}`;
  const byExt = [...registry.values()].find((c) => c.extensions.includes(ext));
  if (!byExt) throw new Error(`No dataset codec for "${nameOrFile}". Known: ${[...registry.keys()].join(", ")}`);
  return byExt;
}

/** Convert a dataset between any two registered formats. */
export function convert(text: string, from: string, to: string, opts?: { columns?: string[] }): string {
  return getCodec(to).stringify(getCodec(from).parse(text), opts);
}

[csv, tsv, json, jsonl, yaml, markdown].forEach(registerCodec);
