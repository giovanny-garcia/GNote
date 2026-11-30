import { watch, type FSWatcher } from "node:fs";
import { promises as fs } from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { parseNote, serializeNote, slugify, type Fields, type Storage, type Vault } from "@gnote/core";

/** Where the scanner's bookkeeping lives inside the vault (hidden, never indexed). */
const MANIFEST = ".gnote-cache/petal-manifest.json";

export interface PetalScanOptions {
  /** Repo roots or parent dirs of repos; `<root>/.petal` and `<root>/<repo>/.petal` are found. */
  roots: string[];
  /** Vault folder ingested notes are written to. */
  destFolder?: string;
  /** Periodic full sweep, ms. fs.watch covers live changes; this is the fallback + discovery tick. */
  sweepMs?: number;
  /** One-shot: sweep once, no watchers or timers. */
  once?: boolean;
}

export interface PetalSweepResult {
  dirs: string[];
  imported: string[];
  updated: string[];
  removed: string[];
  errors: string[];
}

interface ManifestEntry {
  dest: string;
  hash: string;
  repo: string;
}

type Manifest = Record<string, ManifestEntry>;

const norm = (p: string) => path.resolve(p).replace(/\\/g, "/");
const hash = (s: string) => createHash("sha256").update(s).digest("hex");

/**
 * Active Workspace Scanner: watches `.petal/` drop directories across project
 * repos and materializes incoming Markdown into the vault as ordinary notes
 * under `petal/<repo>/`. The vault's own index pipeline (graph, search,
 * variables, SSE feed) then absorbs them — no manual rebuild.
 *
 * Ingested files get `petal_repo` + `petal_source` frontmatter fields for
 * provenance (`path:petal/` and `petal_repo:<repo>` queries work). Ids that
 * collide with an existing non-scanner note are namespaced `<repo>-<id>`.
 */
export class PetalScanner {
  readonly roots: string[];
  readonly destFolder: string;
  readonly sweepMs: number;
  readonly once: boolean;
  private watchers = new Map<string, FSWatcher>();
  private manifest: Manifest = {};
  private timer?: NodeJS.Timeout;
  private flushTimer?: NodeJS.Timeout;
  /** Errors from the last sweep — surfaced via health/status instead of crashing. */
  errors: string[] = [];

  constructor(
    private readonly storage: Storage,
    private readonly vault: Vault,
    private readonly vaultRoot: string | undefined,
    opts: PetalScanOptions,
  ) {
    this.roots = opts.roots.map(norm);
    this.destFolder = opts.destFolder ?? "petal";
    this.sweepMs = opts.sweepMs ?? 15_000;
    this.once = opts.once ?? false;
  }

  // ---- lifecycle ---------------------------------------------------------------

  /** Initial sweep, then watch every discovered .petal dir and re-sweep periodically. */
  async start(): Promise<PetalSweepResult> {
    const first = await this.sweep();
    if (this.once) return first;
    this.watchDiscovered();
    if (!this.timer) {
      this.timer = setInterval(() => {
        void this.sweep()
          .then(() => this.watchDiscovered())
          .catch(() => undefined);
      }, this.sweepMs);
      this.timer.unref?.();
    }
    return first;
  }

  stop(): void {
    clearInterval(this.timer);
    clearTimeout(this.flushTimer);
    this.timer = this.flushTimer = undefined;
    for (const w of this.watchers.values()) w.close();
    this.watchers.clear();
  }

  // ---- discovery ----------------------------------------------------------------

  /** `.petal` dirs at <root> and one level down; roots inside the vault are skipped. */
  async discover(): Promise<{ repo: string; dir: string }[]> {
    const found = new Map<string, { repo: string; dir: string }>();
    const vaultDir = this.vaultRoot ? norm(this.vaultRoot) : undefined;
    const add = async (repoDir: string) => {
      const dir = norm(path.join(repoDir, ".petal"));
      if (vaultDir && (dir === `${vaultDir}/.petal` || dir.startsWith(`${vaultDir}/`))) return;
      try {
        if ((await fs.stat(dir)).isDirectory()) found.set(dir, { repo: path.basename(repoDir), dir });
      } catch { /* no .petal here */ }
    };
    for (const root of this.roots) {
      await add(root);
      try {
        for (const child of await fs.readdir(root, { withFileTypes: true })) {
          if (child.isDirectory() && !child.name.startsWith(".") && child.name !== "node_modules") {
            await add(path.join(root, child.name));
          }
        }
      } catch { /* unreadable root */ }
    }
    return [...found.values()];
  }

  /**
   * All ingest sources for one repo: the `.petal` drop dir (base), `<repo>/docs`
   * by convention, plus any extra repo-relative paths declared in
   * `.petal/ingest.json` (`{"sources": ["docs", "design/specs", "README.md"]}`).
   * Declared dirs are scanned recursively for .md; declared .md files ingest
   * directly. Sources inside the vault are skipped. Nothing is moved or
   * removed from the repo — the vault tree is a projection.
   */
  private async sources(dir: string): Promise<string[]> {
    const repoDir = path.dirname(dir);
    const out: string[] = [dir];
    const seen = new Set([norm(dir)]);
    const vaultDir = this.vaultRoot ? norm(this.vaultRoot) : undefined;
    const add = async (rel: string) => {
      const p = path.resolve(repoDir, rel);
      const np = norm(p);
      if (seen.has(np) || (vaultDir && np.startsWith(`${vaultDir}/`))) return;
      try {
        const st = await fs.stat(p);
        if (st.isDirectory() || p.toLowerCase().endsWith(".md")) {
          seen.add(np);
          out.push(p);
        }
      } catch { /* declared path doesn't exist — skipped */ }
    };
    await add("docs"); // convention: a repo's docs/ lands in the vault in place
    try {
      const raw = await fs.readFile(path.join(dir, "ingest.json"), "utf8");
      const declared = (JSON.parse(raw) as { sources?: unknown }).sources;
      if (Array.isArray(declared)) {
        for (const s of declared) if (typeof s === "string" && s.trim()) await add(s.trim());
      }
    } catch { /* no manifest or bad json — convention only */ }
    return out;
  }

  /** Enumerate .md under a source dir, or the file itself for file sources. */
  private async listSource(src: string): Promise<string[]> {
    try {
      const st = await fs.stat(src);
      if (st.isDirectory()) return this.listMarkdown(src);
      if (st.isFile() && src.toLowerCase().endsWith(".md")) return [src];
    } catch { /* vanished between discovery and sweep */ }
    return [];
  }

  /** Attach an fs.watch to each discovered .petal dir + its extra sources (idempotent). */
  private watchDiscovered(): void {
    void (async () => {
      const dirs = await this.discover();
      const targets: string[] = [];
      for (const { dir } of dirs) {
        targets.push(dir);
        for (const src of await this.sources(dir)) if (src !== dir) targets.push(src);
      }
      const attach = (target: string) => {
        if (this.watchers.has(target)) return;
        const onChange = (_e: string, file: string | Buffer | null | undefined) => {
          if (file?.toString().toLowerCase().endsWith(".md")) {
            clearTimeout(this.flushTimer);
            this.flushTimer = setTimeout(() => void this.sweep().catch(() => undefined), 250);
          }
        };
        try {
          const w = watch(target, { recursive: true }, onChange);
          w.on("error", () => this.watchers.delete(target));
          this.watchers.set(target, w);
        } catch {
          try {
            // file sources can't take {recursive} — watch them plain
            const w = watch(target, onChange);
            w.on("error", () => this.watchers.delete(target));
            this.watchers.set(target, w);
          } catch { /* unwatched; periodic sweep still covers it */ }
        }
      };
      for (const t of targets) attach(norm(t));
      for (const dir of [...this.watchers.keys()]) {
        if (!targets.some((t) => norm(t) === dir)) {
          this.watchers.get(dir)?.close();
          this.watchers.delete(dir);
        }
      }
    })().catch(() => undefined);
  }

  // ---- sweep + ingest -------------------------------------------------------------

  private async loadManifest(): Promise<Manifest> {
    try {
      if (await this.storage.exists(MANIFEST)) {
        this.manifest = JSON.parse(await this.storage.read(MANIFEST));
      }
    } catch {
      this.manifest = {};
    }
    return this.manifest;
  }

  private async saveManifest(): Promise<void> {
    await this.storage.write(MANIFEST, JSON.stringify(this.manifest, null, 2) + "\n").catch(() => undefined);
  }

  /** One full pass: ingest new/changed .md files, drop notes whose source vanished. */
  async sweep(): Promise<PetalSweepResult> {
    const result: PetalSweepResult = { dirs: [], imported: [], updated: [], removed: [], errors: [] };
    const manifest = await this.loadManifest();
    const seen = new Set<string>();

    for (const { repo, dir } of await this.discover()) {
      result.dirs.push(dir);
      const repoDir = path.dirname(dir);
      for (const source of await this.sources(dir)) {
        // .petal files dest-map relative to the drop dir (unchanged
        // convention: .petal/gnote/x.md → petal/<repo>/gnote/x.md). Extra
        // sources dest-map relative to the repo root so the vault mirrors
        // the project's own layout (docs/guide.md → petal/<repo>/docs/guide.md).
        const base = source === dir ? dir : repoDir;
        for (const file of await this.listSource(source)) {
          const src = norm(file);
          seen.add(src);
          try {
            const raw = await fs.readFile(file, "utf8");
            const h = hash(raw);
            const entry = manifest[src];
            const isNew = !entry;
            if (entry?.hash === h) continue;
            const rel = path.relative(base, file);
            const dest = entry?.dest ?? (await this.claimDest(repo, rel, manifest));
            await this.ingest(raw, dest, repo, rel);
            manifest[src] = { dest, hash: h, repo };
            (isNew ? result.imported : result.updated).push(dest);
          } catch (e) {
            result.errors.push(`${src}: ${(e as Error).message}`);
          }
        }
      }
    }

    for (const [src, entry] of Object.entries(manifest)) {
      if (seen.has(src) || !this.roots.some((r) => src.startsWith(`${r}/`))) continue;
      try {
        await this.storage.remove(entry.dest);
        await this.vault.refreshFile(entry.dest);
        result.removed.push(entry.dest);
      } catch { /* already gone */ }
      delete manifest[src];
    }

    this.manifest = manifest;
    if (result.imported.length || result.updated.length || result.removed.length) await this.saveManifest();
    this.errors = result.errors;
    return result;
  }

  private async listMarkdown(dir: string, out: string[] = []): Promise<string[]> {
    try {
      for (const e of await fs.readdir(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) await this.listMarkdown(p, out);
        else if (e.isFile() && e.name.toLowerCase().endsWith(".md") && !e.name.startsWith(".")) out.push(p);
      }
    } catch { /* partial reads are fine */ }
    return out;
  }

  /** Pick a collision-free dest under <destFolder>/<repo>/, honoring existing manifest claims. */
  private async claimDest(repo: string, rel: string, manifest: Manifest): Promise<string> {
    const claimed = new Set(Object.values(manifest).map((m) => m.dest));
    const safe = rel.replace(/\\/g, "/").replace(/\.md$/i, "").split("/").map((s) => slugify(s) || "note").join("/") + ".md";
    const base = `${this.destFolder}/${slugify(repo) || "repo"}`;
    let dest = `${base}/${safe}`;
    for (let i = 2; claimed.has(dest) || (await this.storage.exists(dest)); i++) {
      dest = `${base}/${safe.replace(/\.md$/, `-${i}.md`)}`;
    }
    return dest;
  }

  /** Write the file into the vault with provenance fields; existing scanner-owned ids stay stable. */
  private async ingest(raw: string, dest: string, repo: string, rel: string): Promise<void> {
    const note = parseNote(dest, raw);
    const fields: Fields = { ...note.fields, petal_repo: repo, petal_source: rel.replace(/\\/g, "/") };
    const id = String(fields.id ?? "");
    if (id) {
      const owner = this.vault.get(id);
      if (owner && owner.path !== dest && owner.fields.petal_source === undefined) {
        fields.id = `${slugify(repo)}-${id}`;
      }
    }
    await this.storage.write(dest, serializeNote(fields, note.body));
    await this.vault.refreshFile(dest);
  }
}
