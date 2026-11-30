import { beforeEach, describe, expect, it } from "vitest";
import { MemoryStorage, Vault, parseNote, sectionRange, toggleTask } from "@gnote/core";

let storage: MemoryStorage;
let vault: Vault;

beforeEach(async () => {
  storage = new MemoryStorage({
    "pump.md": "---\nid: pump\ntitle: Pump\n---\nFeeds [[Tank]] and [[tank|the tank]]. `[[Tank]]` in code.",
    "tank.md": "---\nid: tank\ntitle: Tank\naliases: [Reservoir]\n---\nStores water.",
    "notes/log.md": "---\nid: log\ntitle: Log\nrelated: \"[[Tank#Specs]]\"\n---\nSee [[Reservoir]] and ![[Tank]].",
  });
  vault = await Vault.open(storage);
});

describe("Vault", () => {
  it("resolves by id, title, alias and filename", () => {
    expect(vault.resolve("tank")?.id).toBe("tank");
    expect(vault.resolve("TANK")?.id).toBe("tank");
    expect(vault.resolve("reservoir")?.id).toBe("tank");
    expect(vault.resolve("notes/log")?.id).toBe("log");
    expect(vault.resolve("Nope")).toBeUndefined();
  });

  it("creates notes with unique paths and ids", async () => {
    const a = await vault.create({ title: "Valve V-3", tags: ["equipment"], folder: "equipment" });
    const b = await vault.create({ title: "Valve V-3" });
    expect(a.path).toBe("equipment/valve-v-3.md");
    expect(b.path).toBe("valve-v-3.md");
    expect(a.id).not.toBe(b.id);
    expect(vault.resolve("valve v 3")).toBeDefined();
  });

  it("updates fields and body", async () => {
    const n = await vault.update("tank", { fields: { capacity: 500, aliases: null }, body: "Bigger." });
    expect(n.fields.capacity).toBe(500);
    expect(n.aliases).toEqual([]);
    expect(n.body.trim()).toBe("Bigger.");
  });

  it("preserves id through an external file rename (delete+create pairing)", async () => {
    // Note with no explicit id field — id is path-derived ("plain").
    await storage.write("plain.md", "---\ntitle: Plain\n---\nBody.");
    const original = await vault.refreshFile("plain.md");
    expect(original?.id).toBe("plain");

    // External rename: watcher sees the old path gone, then the new path appear.
    await storage.move("plain.md", "renamed-file.md");
    await vault.refreshFile("plain.md"); // delete → tombstone by content hash
    const moved = await vault.refreshFile("renamed-file.md"); // create → pairs, stamps old id

    expect(moved?.id).toBe("plain");
    expect(vault.get("plain")?.path).toBe("renamed-file.md");
    // The file itself gained an explicit id so identity survives future renames.
    expect((await storage.read("renamed-file.md")).includes("id: plain")).toBe(true);
  });

  it("renames, keeps a redirect alias, moves the file and rewrites references", async () => {
    const renamed = await vault.rename("tank", "Storage Tank");
    expect(renamed.path).toBe("storage-tank.md");
    expect(renamed.aliases).toEqual(expect.arrayContaining(["Reservoir", "Tank"]));
    expect(await storage.exists("tank.md")).toBe(false);

    const pump = vault.get("pump")!;
    expect(pump.body).toContain("[[Storage Tank]]");
    expect(pump.body).toContain("[[Storage Tank|the tank]]");
    expect(pump.body).toContain("`[[Tank]]`");

    const log = vault.get("log")!;
    expect(log.body).toContain("![[Storage Tank]]");
    expect(log.body).toContain("[[Storage Tank]] and"); // alias reference rewritten too
    expect(log.fields.related).toBe("[[Storage Tank#Specs]]");
    expect(vault.referrers("tank").map((n) => n.id).sort()).toEqual(["log", "pump"]);
  });

  it("deletes notes and emits events", async () => {
    const events: string[] = [];
    vault.on((e) => events.push(e.type));
    await vault.delete("pump");
    expect(vault.get("pump")).toBeUndefined();
    expect(events).toEqual(["delete"]);
  });

  it("refuses paths that escape the vault", async () => {
    await expect(storage.write("../evil.md", "x")).rejects.toThrow();
  });
});

describe("folders, attachments and tasks", () => {
  it("moves notes between folders without changing their id", async () => {
    const storage = new MemoryStorage({ "a.md": "---\nid: a\ntitle: A\n---\nSee [[B]].", "b.md": "# B" });
    const vault = await Vault.open(storage);
    const moved = await vault.move("a", "inbox/2026");
    expect(moved).toMatchObject({ id: "a", path: "inbox/2026/a.md" });
    expect(vault.get("a")!.path).toBe("inbox/2026/a.md");
    expect(await storage.exists("a.md")).toBe(false);
    expect((await storage.entries()).folders).toEqual(["inbox", "inbox/2026"]);
  });

  it("stores binary attachments and folders in memory storage", async () => {
    const storage = new MemoryStorage({ "x/n.md": "hi" });
    await storage.writeBytes("x/img.png", new Uint8Array([1, 2, 3]));
    await storage.mkdir("empty");
    expect(await storage.entries()).toEqual({ files: ["x/img.png", "x/n.md"], folders: ["empty", "x"] });
    await storage.move("x", "y");
    expect(await storage.readBytes("y/img.png")).toEqual(new Uint8Array([1, 2, 3]));
    await storage.rmdir("y");
    expect((await storage.entries()).files).toEqual([]);
  });

  it("toggles task checkboxes and finds section offsets", () => {
    expect(toggleTask("a\n- [ ] x\n  * [X] y", 1)).toBe("a\n- [x] x\n  * [X] y");
    expect(toggleTask("a\n- [ ] x\n  * [X] y", 2)).toBe("a\n- [ ] x\n  * [ ] y");
    expect(() => toggleTask("plain", 0)).toThrow(/No task/);
    const note = parseNote("n.md", "# T\n\n## Part\n\ntext\n## Next");
    expect(sectionRange(note, "Part")).toEqual({ text: "text", line: 4 });
  });
});
