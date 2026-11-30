import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { MemoryStorage } from "@gnote/core";
import { Workspace } from "@gnote/workspace";
import { createServer } from "@gnote/server";

async function setup() {
  const ws = await Workspace.open(
    new MemoryStorage({
      "pump.md": "---\nid: pump\ntitle: Pump\ntags: [component]\nflow: 10\n---\nFeeds [[Tank]].",
      "tank.md": "---\nid: tank\ntitle: Tank\nin: \"= [[Pump]].flow\"\n---\nGets {{in}}.",
    }),
  );
  return { ws, app: await createServer(ws) };
}

describe("HTTP API", () => {
  it("serves pages, search and suggestions", async () => {
    const { app } = await setup();
    const page = (await app.inject("/api/pages/tank")).json();
    expect(page.html).toContain("Gets 10.");
    expect(page.backlinks.map((b: { id: string }) => b.id)).toEqual(["pump"]);
    expect((await app.inject("/api/pages/Nowhere")).json()).toMatchObject({ exists: false });
    expect((await app.inject("/api/search?q=feeds")).json().hits[0].id).toBe("pump");
    expect((await app.inject("/api/suggest?q=ta")).json()[0].title).toBe("Tank");
  });

  it("switches workspace context to another project root", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "gnote-context-"));
    try {
      const a = path.join(dir, "project-a");
      const b = path.join(dir, "project-b");
      mkdirSync(path.join(a, "docs"), { recursive: true });
      mkdirSync(path.join(b, "docs"), { recursive: true });
      writeFileSync(path.join(a, "docs", "guide.md"), "---\nid: guide\ntitle: Guide\n---\nA docs.");
      writeFileSync(path.join(b, "docs", "spec.md"), "---\nid: spec\ntitle: Spec\n---\nB docs.");

      const ws = await Workspace.open(a);
      const app = await createServer(ws, { openWorkspace: (root) => Workspace.open(root) });
      expect((await app.inject("/api/context")).json()).toMatchObject({ root: a, managed: true });
      const switched = await app.inject({ method: "POST", url: "/api/context", payload: { root: b } });
      expect(switched.statusCode).toBe(200);
      expect(switched.json()).toMatchObject({ ok: true, changed: true, root: b });
      expect((await app.inject("/api/info")).json().root).toBe(b);
      expect((await app.inject("/api/notes")).json().map((n: { id: string }) => n.id)).toEqual(["spec"]);
      expect((await app.inject("/api/notes/guide")).statusCode).toBe(404);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("creates, edits, renames and deletes notes", async () => {
    const { app, ws } = await setup();
    const created = await app.inject({ method: "POST", url: "/api/notes", payload: { title: "Valve", body: "Isolates [[Pump]]." } });
    expect(created.statusCode).toBe(201);
    const id = created.json().id;
    await app.inject({ method: "PUT", url: `/api/notes/${id}`, payload: { fields: { size: 2 } } });
    expect(ws.vault.get(id)!.fields.size).toBe(2);
    await app.inject({ method: "POST", url: "/api/notes/pump/rename", payload: { title: "Feed Pump" } });
    expect(ws.vault.get(id)!.body).toContain("[[Feed Pump]]");
    expect((await app.inject({ method: "DELETE", url: `/api/notes/${id}` })).statusCode).toBe(204);
    expect((await app.inject(`/api/notes/${id}`)).statusCode).toBe(404);
    expect((await app.inject({ method: "POST", url: "/api/notes", payload: {} })).statusCode).toBe(400);
  });

  it("imports an external markdown file once via /api/import-file", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "gnote-import-"));
    try {
      const src = path.join(dir, "spec.md");
      writeFileSync(src, "# Spec\nBody.");
      const { app } = await setup();
      const res = await app.inject({ method: "POST", url: "/api/import-file", payload: { path: src } });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ id: "spec", title: "Spec" });
      const again = await app.inject({ method: "POST", url: "/api/import-file", payload: { path: src } });
      expect(again.json().id).toBe("spec");
      expect((await app.inject("/api/notes")).json()).toHaveLength(3);
      expect((await app.inject({ method: "POST", url: "/api/import-file", payload: { path: path.join(dir, "x.png") } })).statusCode).toBe(400);
      expect((await app.inject({ method: "POST", url: "/api/import-file", payload: { path: path.join(dir, "missing.md") } })).statusCode).toBe(404);
      expect((await app.inject({ method: "POST", url: "/api/import-file", payload: {} })).statusCode).toBe(400);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("imports and exports datasets", async () => {
    const { app } = await setup();
    const plan = (await app.inject({ method: "POST", url: "/api/import", payload: { text: "title,flow\nPump,20\nMixer,5", format: "csv" } })).json();
    expect(plan.map((p: { action: string }) => p.action)).toEqual(["update", "create"]);
    const csv = await app.inject("/api/export?q=has:flow&format=csv&columns=title,flow");
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.body).toBe("title,flow\nMixer,5\nPump,20\n");
  });

  it("exposes graph, variables and evaluation", async () => {
    const { app } = await setup();
    expect((await app.inject("/api/graph?format=dot")).body).toContain('"pump" -> "tank"');
    const vars = (await app.inject("/api/notes/tank/variables")).json();
    expect(vars.fields.find((f: { name: string }) => f.name === "in").value).toBe(10);
    expect(vars.upstream[0].from).toBe("pump");
    expect((await app.inject({ method: "POST", url: "/api/evaluate", payload: { noteId: "pump", expression: "flow * 3" } })).json().value).toBe(30);
  });
});

describe("Obsidian-style API", () => {
  async function vault() {
    const storage = new MemoryStorage({
      "notes/pump.md": "---\nid: pump\ntitle: Pump\n---\n- [ ] inspect\n\n![[diagram.png]]",
      "tank.md": "# Tank\n\nThe pump feeds this. [[Pump]] too.",
      "mixer.md": "# Mixer\n\nNo link, but mentions the Pump here.",
      "templates/daily.md": "---\ntags: [journal]\nmood: ok\n---\n# Daily\n\n## {{title}}\nWritten {{date:YYYY}}.",
    });
    await storage.writeBytes("attachments/diagram.png", new Uint8Array([137, 80, 78, 71]));
    const ws = await Workspace.open(storage);
    return { ws, storage, app: await createServer(ws) };
  }

  it("serves the file tree and attachments, and stores uploads", async () => {
    const { app } = await vault();
    const tree = (await app.inject("/api/tree")).json();
    expect(tree.folders).toEqual(["attachments", "notes", "templates"]);
    expect(tree.files).toEqual(["attachments/diagram.png"]);
    expect(tree.notes.map((n: { id: string }) => n.id)).toContain("pump");
    const img = await app.inject("/api/files/attachments/diagram.png");
    expect(img.headers["content-type"]).toBe("image/png");
    expect(img.rawPayload).toEqual(Buffer.from([137, 80, 78, 71]));
    expect((await app.inject("/api/files/.gnote/settings.json")).statusCode).toBe(400);
    expect((await app.inject("/api/pages/pump")).json().html).toContain('src="/api/files/attachments/diagram.png"');
    const up = await app.inject({ method: "POST", url: "/api/attachments", payload: { name: "diagram.png", data: Buffer.from("x").toString("base64") } });
    expect(up.json().path).toBe("attachments/diagram 1.png");
  });

  it("manages folders and moves notes and folders", async () => {
    const { app, ws } = await vault();
    expect((await app.inject({ method: "POST", url: "/api/folders", payload: { path: "inbox" } })).statusCode).toBe(201);
    expect((await app.inject({ method: "POST", url: "/api/notes/tank/move", payload: { folder: "inbox" } })).json().path).toBe("inbox/tank.md");
    await app.inject({ method: "POST", url: "/api/files/move", payload: { from: "inbox", to: "archive/inbox" } });
    expect(ws.vault.get("tank")!.path).toBe("archive/inbox/tank.md");
    expect(ws.graph.backlinks("pump").map((e) => e.from)).toEqual(["tank"]);
    expect((await app.inject({ method: "DELETE", url: "/api/folders?path=archive" })).statusCode).toBe(204);
    expect(ws.vault.get("tank")).toBeUndefined();
  });

  it("toggles tasks and reports connections", async () => {
    const { app, ws } = await vault();
    await app.inject({ method: "POST", url: "/api/notes/pump/tasks", payload: { line: 0 } });
    expect(ws.vault.get("pump")!.raw).toBe("---\nid: pump\ntitle: Pump\n---\n- [x] inspect\n\n![[diagram.png]]");
    expect((await app.inject({ method: "POST", url: "/api/notes/pump/tasks", payload: { line: 1 } })).statusCode).toBe(400);
    const c = (await app.inject("/api/notes/pump/connections")).json();
    expect(c.backlinks).toEqual([{ id: "tank", title: "Tank", path: "tank.md", items: [{ kind: "body", line: 3, context: "The pump feeds this. [[Pump]] too." }] }]);
    expect(c.mentions.map((m: { id: string }) => m.id)).toEqual(["mixer"]);
    expect(c.outgoing).toEqual([{ target: "diagram.png", kind: "body", file: "attachments/diagram.png" }]);
    expect(ws.graph.redLinks()).toEqual([]);
  });

  it("creates daily notes from templates and persists settings", async () => {
    const { app, ws, storage } = await vault();
    await app.inject({ method: "PUT", url: "/api/settings", payload: { dailyTemplate: "Daily", bookmarks: ["pump"] } });
    expect(JSON.parse(await storage.read(".gnote/settings.json"))).toMatchObject({ dailyTemplate: "Daily", bookmarks: ["pump"], dailyFolder: "journal" });
    const daily = (await app.inject({ method: "POST", url: "/api/daily", payload: { date: "2026-03-04" } })).json();
    expect(daily).toMatchObject({ id: "2026-03-04", title: "2026-03-04", path: "journal/2026-03-04.md", tags: ["journal"] });
    const note = ws.vault.get("2026-03-04")!;
    expect(note.body.trimStart()).toBe("## 2026-03-04\nWritten 2026.");
    expect(note.fields.mood).toBe("ok");
    expect((await app.inject({ method: "POST", url: "/api/daily", payload: { date: "2026-03-04" } })).json().id).toBe("2026-03-04");
    expect((await app.inject("/api/templates")).json().map((t: { title: string }) => t.title)).toEqual(["Daily"]);
    expect((await app.inject("/api/pages/daily")).json().html).toContain("{{title}}");
    const fromTpl = (await app.inject({ method: "POST", url: "/api/notes", payload: { title: "Standup", template: "daily" } })).json();
    expect(ws.vault.get(fromTpl.id)!.body).toContain("## Standup");
    expect((await app.inject("/api/tags")).json()).toEqual([{ tag: "journal", count: 3 }]);
  });
});

describe("hardening", () => {
  it("returns 404 { error } for unknown notes and reports health", async () => {
    const { app } = await setup();
    const missing = await app.inject("/api/notes/nope");
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({ error: "Note not found: nope" });
    const health = await app.inject("/api/health");
    expect(health.statusCode).toBe(200);
    expect(health.json().notes).toBe(2);
  });

  it("rejects malformed bodies and params with 400, not 500", async () => {
    const { app } = await setup();
    const bad = [
      await app.inject({ method: "POST", url: "/api/notes", payload: {} }),
      await app.inject({ method: "POST", url: "/api/notes", payload: { title: 42 } }),
      await app.inject({ method: "POST", url: "/api/notes", payload: { title: "   " } }),
      await app.inject({ method: "POST", url: "/api/evaluate", payload: { noteId: "pump" } }),
      await app.inject({ method: "POST", url: "/api/evaluate", payload: { expression: "1" } }),
      await app.inject({ method: "POST", url: "/api/files/move", payload: { from: "a" } }),
      await app.inject({ method: "POST", url: "/api/attachments", payload: { name: "x.png" } }),
      await app.inject({ method: "POST", url: "/api/notes/pump/tasks", payload: { line: "nope" } }),
      await app.inject({ method: "POST", url: "/api/notes/pump/tasks", payload: {} }),
      await app.inject({ method: "DELETE", url: "/api/files" }),
    ];
    for (const res of bad) {
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toBeTruthy();
    }
    expect((await app.inject({ method: "POST", url: "/api/evaluate", payload: { noteId: "nope", expression: "1" } })).statusCode).toBe(404);
  });

  it("clamps invalid limit/offset/depth query params to safe defaults", async () => {
    const { app } = await setup();
    expect((await app.inject("/api/search?limit=abc")).statusCode).toBe(200);
    expect((await app.inject("/api/search?limit=-5&offset=nonsense")).statusCode).toBe(200);
    expect((await app.inject("/api/suggest?limit=999999")).statusCode).toBe(200);
    expect((await app.inject("/api/graph?id=pump&depth=deep")).statusCode).toBe(200);
  });

  it("blocks path traversal on /api/files/*", async () => {
    const { app } = await setup();
    for (const url of ["/api/files/%2e%2e%2f", "/api/files/%2e%2e%2f%2e%2e%2fetc%2fpasswd", "/api/files/..%2fsecret.md"]) {
      const res = await app.inject(url);
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toBeTruthy();
    }
    expect((await app.inject("/api/files/missing.png")).statusCode).toBe(404);
  });

  it("round-trips attachment uploads and enforces the size limit", async () => {
    const ws = await Workspace.open(new MemoryStorage({ "a.md": "---\nid: a\ntitle: A\n---\n" }));
    const app = await createServer(ws, { maxAttachmentBytes: 8 });
    const payload = Buffer.from([1, 2, 3, 4]).toString("base64");
    const up = await app.inject({ method: "POST", url: "/api/attachments", payload: { name: "blob.bin", data: payload } });
    expect(up.statusCode).toBe(201);
    const fetched = await app.inject(`/api/files/${up.json().path}`);
    expect(fetched.statusCode).toBe(200);
    expect(fetched.rawPayload).toEqual(Buffer.from([1, 2, 3, 4]));
    const big = await app.inject({ method: "POST", url: "/api/attachments", payload: { name: "big.bin", data: Buffer.from("012345678").toString("base64") } });
    expect(big.statusCode).toBe(413);
    const junk = await app.inject({ method: "POST", url: "/api/attachments", payload: { name: "junk.bin", data: "!!!not-base64!!!" } });
    expect(junk.statusCode).toBe(400);
  });

  it("sets security headers on API responses", async () => {
    const { app } = await setup();
    const res = await app.inject("/api/health");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    // Embeddable: PGCD and other local tools frame the web UI cross-origin.
    expect(res.headers["x-frame-options"]).toBeUndefined();
    expect(res.headers["referrer-policy"]).toBe("no-referrer");
    const file = await app.inject("/api/files/nope.txt");
    expect(file.headers["x-content-type-options"]).toBe("nosniff");
  });

  it("accepts plain POSTs to routes with all-optional bodies", async () => {
    const { app } = await setup();
    expect((await app.inject({ method: "POST", url: "/api/daily" })).statusCode).toBe(200);
  });
});
