import { describe, expect, it } from "vitest";
import { MemoryStorage, Vault } from "@gnote/core";
import { codecs, convert, getCodec, importRows, notesToRows, rowsToDrafts, type Row } from "@gnote/datasets";

const rows: Row[] = [
  { tag: "P-101", name: "Feed Pump", flow: 120, active: true, feeds: "T-1", notes: "has, comma" },
  { tag: "T-1", name: "Tank", flow: null, active: false, feeds: null, notes: 'quote "x"' },
];

describe("codecs", () => {
  it("round-trips every built-in format", () => {
    for (const c of codecs()) {
      const back = c.parse(c.stringify(rows));
      expect(back, c.name).toEqual(rows);
    }
  });

  it("coerces CSV types and keeps leading-zero codes as strings", () => {
    expect(getCodec("csv").parse("a,b,c,d,e\n1.5,true,,007,\"[1,2]\"\n")).toEqual([{ a: 1.5, b: true, c: null, d: "007", e: [1, 2] }]);
  });

  it("looks up by name, extension or file name", () => {
    expect(getCodec("plant.TSV").name).toBe("tsv");
    expect(getCodec(".ndjson").name).toBe("jsonl");
    expect(() => getCodec("xlsx")).toThrow(/No dataset codec/);
  });

  it("converts between formats", () => {
    expect(convert('[{"a":1,"b":"x"}]', "json", "markdown")).toBe("| a | b |\n| --- | --- |\n| 1 | x |\n");
    expect(convert("| a | b |\n|---|---|\n| 1 | x |", "markdown", "csv")).toBe("a,b\n1,x\n");
  });

  it("ignores prototype-polluting keys", () => {
    const parsed = getCodec("json").parse('[{"__proto__": {"x": 1}, "ok": 1}]');
    expect(parsed).toEqual([{ ok: 1 }]);
    expect(({} as Record<string, unknown>).x).toBeUndefined();
  });
});

describe("rows ↔ notes", () => {
  it("builds drafts with templates, link columns and tags", () => {
    const [d] = rowsToDrafts(rows, { title: "{{tag}} {{name}}", body: "Flow is {{flow}}.", links: ["feeds"], tags: ["equipment", "{{tag}}"] });
    expect(d.title).toBe("P-101 Feed Pump");
    expect(d.body).toBe("Flow is 120.");
    expect(d.fields).toMatchObject({ tag: "P-101", flow: 120, feeds: "[[T-1]]" });
    expect(d.tags).toEqual(["equipment", "P-101"]);
  });

  it("imports, then upserts by key without duplicating", async () => {
    const vault = await Vault.open(new MemoryStorage());
    const first = await importRows(vault, rows, { key: "tag", title: "name", links: ["feeds"], folder: "equipment" });
    expect(first.map((p) => p.action)).toEqual(["create", "create"]);
    expect(vault.size).toBe(2);

    const second = await importRows(vault, [{ ...rows[0], flow: 150 }, rows[1]], { key: "tag", title: "name", links: ["feeds"] });
    expect(second.map((p) => p.action)).toEqual(["update", "skip"]);
    expect(vault.size).toBe(2);
    expect(vault.resolve("Feed Pump")!.fields.flow).toBe(150);
    expect(vault.resolve("Feed Pump")!.links.map((l) => [l.kind, l.target])).toEqual([["feeds", "T-1"]]);
  });

  it("dry-runs without writing", async () => {
    const vault = await Vault.open(new MemoryStorage());
    const plan = await importRows(vault, rows, { dryRun: true });
    expect(plan.length).toBe(2);
    expect(vault.size).toBe(0);
  });

  it("exports notes to rows with optional columns and computed values", async () => {
    const vault = await Vault.open(new MemoryStorage({ "a.md": "---\nid: a\ntitle: A\ntags: [x]\nn: 2\nd: \"= n * 2\"\n---\nBody" }));
    expect(notesToRows(vault.notes(), { includeBody: true })).toEqual([{ id: "a", title: "A", path: "a.md", tags: ["x"], n: 2, d: "= n * 2", body: "Body" }]);
    expect(notesToRows(vault.notes(), { columns: ["title", "d"], readFields: (n) => ({ ...n.fields, d: 4 }) })).toEqual([{ title: "A", d: 4 }]);
  });
});
