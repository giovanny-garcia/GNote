import { promises as fs } from "node:fs";
import path from "node:path";

/**
 * Where note files live. Swap implementations to put a vault on disk, in memory,
 * in a browser, or behind a remote API without touching anything else.
 * Paths are vault-relative POSIX paths.
 */
export interface Storage {
  list(): Promise<string[]>;
  read(file: string): Promise<string>;
  write(file: string, content: string): Promise<void>;
  remove(file: string): Promise<void>;
  exists(file: string): Promise<boolean>;
  move(from: string, to: string): Promise<void>;
  /** Every file (any extension) and folder, skipping hidden ones. Powers file explorers and attachments. */
  entries?(): Promise<{ files: string[]; folders: string[] }>;
  readBytes?(file: string): Promise<Uint8Array>;
  writeBytes?(file: string, data: Uint8Array): Promise<void>;
  mkdir?(dir: string): Promise<void>;
  /** Remove a folder and everything inside it. */
  rmdir?(dir: string): Promise<void>;
}

const IGNORED_DIRS = new Set([".git", "node_modules", ".gnote-cache", ".obsidian", ".trash"]);

const isHidden = (name: string) => name.startsWith(".") || IGNORED_DIRS.has(name);

/** Errors worth retrying: transient on network mounts (SMB oplocks, AV/indexer locks). */
const RETRYABLE = new Set(["ENOENT", "EPERM", "EACCES", "EBUSY", "EAGAIN"]);

async function retry<T>(fn: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (e) {
      if (attempt >= 2 || !RETRYABLE.has((e as NodeJS.ErrnoException).code ?? "")) throw e;
      await new Promise((r) => setTimeout(r, 50 * (attempt + 1)));
    }
  }
}

export function assertSafe(file: string): string {
  const norm = path.posix.normalize(file.replace(/\\/g, "/"));
  if (norm.startsWith("../") || norm === ".." || path.posix.isAbsolute(norm)) {
    throw new Error(`Path escapes vault: ${file}`);
  }
  return norm;
}

export class FileSystemStorage implements Storage {
  readonly root: string;
  constructor(root: string) {
    this.root = path.resolve(root);
  }

  private abs(file: string): string {
    return path.join(this.root, ...assertSafe(file).split("/"));
  }

  async list(): Promise<string[]> {
    const out: string[] = [];
    const walk = async (dir: string, rel: string) => {
      let entries;
      try {
        entries = await fs.readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        if (e.isDirectory()) {
          if (!IGNORED_DIRS.has(e.name)) await walk(path.join(dir, e.name), rel ? `${rel}/${e.name}` : e.name);
        } else if (e.isFile() && e.name.toLowerCase().endsWith(".md")) {
          out.push(rel ? `${rel}/${e.name}` : e.name);
        }
      }
    };
    await walk(this.root, "");
    return out.sort();
  }

  read(file: string): Promise<string> {
    return fs.readFile(this.abs(file), "utf8");
  }

  private tmpSeq = 0;

  async write(file: string, content: string): Promise<void> {
    const abs = this.abs(file);
    await fs.mkdir(path.dirname(abs), { recursive: true });
    const tmp = `${abs}.${process.pid}.${this.tmpSeq++}.tmp`;
    try {
      await retry(async () => {
        await fs.writeFile(tmp, content, "utf8");
        await fs.rename(tmp, abs);
      });
    } finally {
      await fs.rm(tmp, { force: true }).catch(() => undefined);
    }
  }

  remove(file: string): Promise<void> {
    return fs.rm(this.abs(file), { force: true });
  }

  async exists(file: string): Promise<boolean> {
    try {
      await fs.access(this.abs(file));
      return true;
    } catch {
      return false;
    }
  }

  async move(from: string, to: string): Promise<void> {
    const dest = this.abs(to);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await retry(() => fs.rename(this.abs(from), dest));
  }

  async entries(): Promise<{ files: string[]; folders: string[] }> {
    const files: string[] = [];
    const folders: string[] = [];
    const walk = async (dir: string, rel: string) => {
      let entries;
      try {
        entries = await fs.readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        if (isHidden(e.name)) continue;
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) {
          folders.push(r);
          await walk(path.join(dir, e.name), r);
        } else if (e.isFile() && !e.name.endsWith(".tmp")) files.push(r);
      }
    };
    await walk(this.root, "");
    return { files: files.sort(), folders: folders.sort() };
  }

  async readBytes(file: string): Promise<Uint8Array> {
    return new Uint8Array(await fs.readFile(this.abs(file)));
  }

  async writeBytes(file: string, data: Uint8Array): Promise<void> {
    const abs = this.abs(file);
    await fs.mkdir(path.dirname(abs), { recursive: true });
    await fs.writeFile(abs, data);
  }

  async mkdir(dir: string): Promise<void> {
    await fs.mkdir(this.abs(dir), { recursive: true });
  }

  async rmdir(dir: string): Promise<void> {
    if (!assertSafe(dir) || assertSafe(dir) === ".") throw new Error("Refusing to remove the vault root");
    await fs.rm(this.abs(dir), { recursive: true, force: true });
  }
}

export class MemoryStorage implements Storage {
  readonly files = new Map<string, string>();
  constructor(initial: Record<string, string> = {}) {
    for (const [k, v] of Object.entries(initial)) this.files.set(assertSafe(k), v);
  }
  async list() {
    return [...this.files.keys()].filter((f) => f.toLowerCase().endsWith(".md")).sort();
  }
  async read(file: string) {
    const v = this.files.get(assertSafe(file));
    if (v === undefined) throw new Error(`Not found: ${file}`);
    return v;
  }
  async write(file: string, content: string) {
    this.files.set(assertSafe(file), content);
  }
  async remove(file: string) {
    this.files.delete(assertSafe(file));
    this.binaries.delete(assertSafe(file));
  }
  async exists(file: string) {
    const k = assertSafe(file);
    return this.files.has(k) || this.binaries.has(k) || this.folders.has(k);
  }
  readonly binaries = new Map<string, Uint8Array>();
  readonly folders = new Set<string>();

  async move(from: string, to: string) {
    const src = assertSafe(from);
    const dest = assertSafe(to);
    const prefix = `${src}/`;
    let moved = false;
    for (const map of [this.files, this.binaries] as Map<string, unknown>[]) {
      for (const [k, v] of [...map]) {
        if (k === src || k.startsWith(prefix)) {
          map.delete(k);
          map.set(dest + k.slice(src.length), v);
          moved = true;
        }
      }
    }
    for (const f of [...this.folders]) {
      if (f === src || f.startsWith(prefix)) {
        this.folders.delete(f);
        this.folders.add(dest + f.slice(src.length));
        moved = true;
      }
    }
    if (!moved) throw new Error(`Not found: ${from}`);
  }
  async entries() {
    const files = [...this.files.keys(), ...this.binaries.keys()].filter((f) => !f.split("/").some(isHidden)).sort();
    const folders = new Set([...this.folders].filter((f) => !f.split("/").some(isHidden)));
    for (const f of files) {
      const parts = f.split("/");
      for (let i = 1; i < parts.length; i++) folders.add(parts.slice(0, i).join("/"));
    }
    return { files, folders: [...folders].sort() };
  }
  async readBytes(file: string) {
    const k = assertSafe(file);
    const b = this.binaries.get(k) ?? (this.files.has(k) ? new TextEncoder().encode(this.files.get(k)) : undefined);
    if (!b) throw new Error(`Not found: ${file}`);
    return b;
  }
  async writeBytes(file: string, data: Uint8Array) {
    this.binaries.set(assertSafe(file), data);
  }
  async mkdir(dir: string) {
    this.folders.add(assertSafe(dir));
  }
  async rmdir(dir: string) {
    const d = assertSafe(dir);
    for (const map of [this.files, this.binaries] as Map<string, unknown>[]) for (const k of [...map.keys()]) if (k.startsWith(`${d}/`)) map.delete(k);
    for (const f of [...this.folders]) if (f === d || f.startsWith(`${d}/`)) this.folders.delete(f);
  }
}
