import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { MemoryStorage } from "@gnote/core";
import { Workspace } from "@gnote/workspace";

const files = {
  "pump.md": "---\nid: pump\ntitle: Pump\ntags: [component]\nflow: 10\ndouble: \"= flow * 2\"\n---\nFeeds [[Tank]].",
  "tank.md": "---\nid: tank\ntitle: Tank\ntags: [component]\ninflow: \"= [[Pump]].double\"\n---\nInflow {{inflow}}. Links [[Ghost]].",
};

describe("Workspace", () => {
  let dir: string | undefined;
  afterEach(() => dir && rmSync(dir, { recursive: true, force: true }));

  it("keeps graph, search and variables in sync with edits", async () => {
    const ws = await Workspace.open(new MemoryStorage(files));
    expect((ws.page("tank") as { html: string }).html).toContain("Inflow 20.");
    await ws.vault.update("pump", { fields: { flow: 50 } });
    expect((ws.page("tank") as { html: string }).html).toContain("Inflow 100.");
    expect(ws.search.search("double>=100").hits.map((h) => h.id)).toEqual(["pump"]);
    const created = await ws.vault.create({ title: "Ghost", body: "Boo" });
    expect(ws.graph.redLinks()).toEqual([]);
    expect(ws.search.search("boo").hits[0].id).toBe(created.id);
    await ws.vault.rename("pump", "Feed Pump");
    expect(ws.vault.get("tank")!.fields.inflow).toBe("= [[Feed Pump]].double"); // expressions are refactored too
    expect(ws.variables.value("tank", "inflow").value).toBe(100);
  });

  it("reports variable flow and health", async () => {
    const ws = await Workspace.open(new MemoryStorage(files));
    expect(ws.flow("pump").downstream.map((e) => e.to)).toEqual(["tank"]);
    const h = ws.health();
    expect(h.redLinks.map((r) => r.target)).toEqual(["Ghost"]);
    expect(h.variableErrors).toEqual([]);
  });

  it("exports computed values and re-imports them", async () => {
    const ws = await Workspace.open(new MemoryStorage(files));
    const csv = ws.exportDataset("tag:component", "csv", { columns: ["title", "flow", "double"] });
    expect(csv).toBe("title,flow,double\nPump,10,20\nTank,,\n");
    const plan = await ws.importDataset("title,flow\nPump,11\nValve,3\n", "csv");
    expect(plan.map((p) => p.action)).toEqual(["update", "create"]);
    expect(ws.variables.value("pump", "double").value).toBe(22);
  });

  it("watches the file system for external edits", async () => {
    dir = mkdtempSync(path.join(tmpdir(), "gnote-"));
    for (const [f, c] of Object.entries(files)) writeFileSync(path.join(dir, f), c);
    const ws = await Workspace.open(dir);
    const stop = ws.watch();
    const changed = new Promise<string[]>((resolve) => ws.onChange(resolve));
    writeFileSync(path.join(dir, "ghost.md"), "---\nid: ghost\ntitle: Ghost\n---\nNow I exist.");
    expect(await changed).toEqual(["ghost"]);
    expect(ws.graph.redLinks()).toEqual([]);
    stop();
  });

  it("ingests .petal drops from project repos and tracks them", async () => {
    dir = mkdtempSync(path.join(tmpdir(), "gnote-scan-"));
    const petal = path.join(dir, "repo-a", ".petal");
    mkdirSync(path.join(petal, "wave-01"), { recursive: true });
    writeFileSync(path.join(petal, "wave-01", "report.md"), "---\nid: w1-report\ntitle: Wave 01 Report\ntags: [petal]\nstatus: done\n---\nMerged 3 tasks.");
    writeFileSync(path.join(petal, "clash.md"), "---\nid: pump\ntitle: Repo A Pump\n---\nId collides with the vault.");
    mkdirSync(path.join(dir, "repo-b")); // no .petal dir — ignored

    const ws = await Workspace.open(new MemoryStorage(files));
    const r = await ws.scan({ roots: [dir], once: true });
    expect(r!.dirs).toHaveLength(1);
    expect(r!.imported.sort()).toEqual(["petal/repo-a/clash.md", "petal/repo-a/wave-01/report.md"]);
    expect(r!.errors).toEqual([]);

    const report = ws.vault.get("w1-report")!;
    expect(report.path).toBe("petal/repo-a/wave-01/report.md");
    expect(report.fields.status).toBe("done");
    expect(report.fields.petal_repo).toBe("repo-a");
    // id collision with the vault's own "pump" is namespaced
    const clash = ws.vault.get("repo-a-pump")!;
    expect(clash.fields.petal_source).toBe("clash.md");
    expect(ws.vault.get("pump")!.title).toBe("Pump");
    expect(ws.search.search("merged 3 tasks").hits[0].id).toBe("w1-report");

    // edits re-ingest; deletes remove the vault copy
    writeFileSync(path.join(petal, "wave-01", "report.md"), "---\nid: w1-report\ntitle: Wave 01 Report\nstatus: revised\n---\nMerged 3 tasks, all green.");
    rmSync(path.join(petal, "clash.md"));
    const r2 = await ws.scan({ roots: [dir], once: true });
    expect(r2!.updated).toEqual(["petal/repo-a/wave-01/report.md"]);
    expect(r2!.removed).toEqual(["petal/repo-a/clash.md"]);
    expect(ws.vault.get("w1-report")!.fields.status).toBe("revised");
    expect(ws.vault.get("repo-a-pump")).toBeUndefined();
  });

  it("ingests docs/ by convention and .petal/ingest.json declared sources", async () => {
    dir = mkdtempSync(path.join(tmpdir(), "gnote-scan-"));
    const repo = path.join(dir, "repo-a");
    mkdirSync(path.join(repo, ".petal"), { recursive: true });
    mkdirSync(path.join(repo, "docs"), { recursive: true });
    mkdirSync(path.join(repo, "design", "specs"), { recursive: true });
    writeFileSync(path.join(repo, "docs", "guide.md"), "---\nid: guide\ntitle: Guide\n---\nDocs live here.");
    writeFileSync(path.join(repo, "design", "specs", "spec.md"), "---\nid: spec\ntitle: Spec\n---\nDeclared.");
    writeFileSync(path.join(repo, ".petal", "ingest.json"), '{"sources": ["design/specs", "README.md", "missing-dir"]}');
    writeFileSync(path.join(repo, "README.md"), "---\nid: readme\ntitle: Readme\n---\nRoot file.");

    const ws = await Workspace.open(new MemoryStorage(files));
    const r = await ws.scan({ roots: [dir], once: true });
    expect(r!.imported.sort()).toEqual([
      "petal/repo-a/design/specs/spec.md",
      "petal/repo-a/docs/guide.md",
      "petal/repo-a/readme.md",
    ]);
    expect(ws.vault.get("guide")!.fields.petal_source).toBe("docs/guide.md");
    expect(ws.vault.get("readme")!.fields.petal_source).toBe("README.md");
    // source files are projections — still in place in the repo
    expect(ws.vault.get("spec")!.path).toBe("petal/repo-a/design/specs/spec.md");

    // dropping the declaration removes only its notes; docs convention stays
    rmSync(path.join(repo, ".petal", "ingest.json"));
    rmSync(path.join(repo, "design"), { recursive: true, force: true });
    const r2 = await ws.scan({ roots: [dir], once: true });
    expect(r2!.removed.sort()).toEqual(["petal/repo-a/design/specs/spec.md", "petal/repo-a/readme.md"]);
    expect(ws.vault.get("guide")).toBeDefined();
  });

  it("imports an external markdown file once and opens vault files in place", async () => {
    dir = mkdtempSync(path.join(tmpdir(), "gnote-open-"));
    const vaultDir = path.join(dir, "vault");
    const outside = path.join(dir, "outside");
    mkdirSync(vaultDir, { recursive: true });
    mkdirSync(outside);
    writeFileSync(path.join(vaultDir, "inner.md"), "---\nid: inner\ntitle: Inner\n---\nAlready here.");
    writeFileSync(path.join(outside, "Design Doc.md"), "# Design Doc\nDraft.");
    writeFileSync(path.join(outside, "readme.txt"), "not markdown");
    const ws = await Workspace.open(vaultDir);

    // already inside the vault → opens in place, no copy
    const inner = await ws.importFile(path.join(vaultDir, "inner.md"));
    expect(inner.id).toBe("inner");
    expect(ws.vault.notes()).toHaveLength(1);

    // external file → copied in with provenance
    const src = path.resolve(outside, "Design Doc.md");
    const imported = await ws.importFile(src);
    expect(imported.path).toBe("Design Doc.md");
    expect(imported.title).toBe("Design Doc");
    expect(imported.fields.imported_from).toBe(src.replace(/\\/g, "/"));

    // opening the same file again returns the same note — no duplicates, edits preserved
    const again = await ws.importFile(src);
    expect(again.id).toBe(imported.id);
    expect(ws.vault.notes()).toHaveLength(2);

    // a same-name file elsewhere gets a collision-free path instead of overwriting
    mkdirSync(path.join(dir, "other"));
    writeFileSync(path.join(dir, "other", "Design Doc.md"), "---\nid: other-doc\ntitle: Other Doc\n---\nDifferent file.");
    const second = await ws.importFile(path.join(dir, "other", "Design Doc.md"));
    expect(second.path).toBe("Design Doc 2.md");

    await expect(ws.importFile(path.join(outside, "readme.txt"))).rejects.toMatchObject({ statusCode: 400 });
    await expect(ws.importFile(path.join(outside, "missing.md"))).rejects.toMatchObject({ statusCode: 404 });
  });
});
