import { existsSync, statSync } from "node:fs";
import path from "node:path";
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import fastifyStatic from "@fastify/static";
import { codecs, getCodec, type ImportOptions } from "@gnote/datasets";
import { toggleTask, type FieldValue } from "@gnote/core";
import type { VaultSettings, Workspace } from "@gnote/workspace";

const MIME: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", svg: "image/svg+xml", webp: "image/webp", bmp: "image/bmp", avif: "image/avif", ico: "image/x-icon",
  pdf: "application/pdf", mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", m4a: "audio/mp4", flac: "audio/flac", webm: "video/webm", mp4: "video/mp4", mov: "video/quicktime",
  txt: "text/plain; charset=utf-8", md: "text/markdown; charset=utf-8", csv: "text/csv; charset=utf-8", json: "application/json",
};

const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;

const str = { type: "string" };
const strArr = { type: "array", items: str };
const obj = { type: "object" };
const idParams = { type: "object", properties: { id: str }, required: ["id"] };
const body = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties, required });
const query = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties, required });

/** Bounded integer for query params: unparseable input falls back to `def`, then clamps into [min, max]. */
const intParam = (v: unknown, def: number, min: number, max: number): number => {
  const n = typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.trunc(n))) : def;
};

/** Re-throw a client-caused error (bad codec, unparseable dataset) as a 400. */
const tryBadRequest = async <T>(fn: () => T | Promise<T>): Promise<T> => {
  try {
    return await fn();
  } catch (e) {
    const err = e as Error & { statusCode?: number };
    throw Object.assign(err, { statusCode: err.statusCode ?? 400 });
  }
};

export interface ServerOptions {
  /** Directory containing the built web UI (index.html). */
  webRoot?: string;
  logger?: boolean;
  /** Maximum decoded attachment size in bytes (default 25 MB). */
  maxAttachmentBytes?: number;
  /** Runtime project-context switching: open a different workspace root on demand. */
  openWorkspace?: (root: string) => Promise<Workspace>;
}

/** Build the HTTP API (and optionally host the web UI) for a workspace. */
export async function createServer(ws: Workspace, opts: ServerOptions = {}): Promise<FastifyInstance> {
  // coerceTypes: false so {title: 42} is a 400, not silently rewritten to "42".
  const app = Fastify({ logger: opts.logger ?? false, bodyLimit: 64 * 1024 * 1024, ajv: { customOptions: { coerceTypes: false } } });
  const maxAttachmentBytes = opts.maxAttachmentBytes ?? MAX_ATTACHMENT_BYTES;

  const noteSummary = (id: string) => {
    const n = ws.vault.get(id)!;
    return { id: n.id, title: n.title, path: n.path, tags: n.tags, aliases: n.aliases };
  };
  const mustNote = (id: string) => {
    const n = ws.note(id);
    if (!n) throw Object.assign(new Error(`Note not found: ${id}`), { statusCode: 404 });
    return n;
  };

  app.setErrorHandler((err: FastifyError, req, reply) => {
    const status = err.statusCode && err.statusCode >= 400 && err.statusCode < 600 ? err.statusCode : 500;
    if (status >= 500) req.log.error(err);
    void reply.status(status).send({ error: status >= 500 ? "Internal server error" : err.message });
  });

  // A missing body validates as `{}` so routes with all-optional bodies accept plain POSTs.
  app.addHook("preValidation", async (req) => {
    if (req.body === undefined) req.body = {};
  });

  // No x-frame-options: localhost-only by design and intended to be embedded
  // (e.g. the Petal Gear deck frames the web UI on a different origin).
  app.addHook("onSend", async (_req, reply) => {
    reply.header("x-content-type-options", "nosniff").header("referrer-policy", "no-referrer");
  });

  app.get("/api/info", async () => ({
    root: ws.root,
    notes: ws.vault.size,
    codecs: codecs().map((c) => ({ name: c.name, extensions: c.extensions })),
    context: { root: ws.root ?? null, managed: !!opts.openWorkspace },
    petal: { roots: ws.scanner?.roots ?? ws.settings.petalRoots, watching: !!ws.scanner },
  }));

  /** Current project/workspace context. The deck uses this to make GNote edit the active project in place. */
  app.get("/api/context", async () => ({ root: ws.root ?? null, managed: !!opts.openWorkspace }));

  app.post<{ Body: { root: string } }>(
    "/api/context",
    { schema: { body: body({ root: str }, ["root"]) } },
    async (req) => tryBadRequest(async () => {
      if (!opts.openWorkspace) throw Object.assign(new Error("Workspace switching is not enabled"), { statusCode: 400 });
      const root = path.resolve(String(req.body.root || ""));
      if (!existsSync(root) || !statSync(root).isDirectory()) {
        throw Object.assign(new Error(`Context root is not a directory: ${root}`), { statusCode: 400 });
      }
      if (path.resolve(ws.root ?? "") === root) return { ok: true, changed: false, root: ws.root, notes: ws.vault.size };
      const next = await opts.openWorkspace(root);
      const previous = ws;
      ws = next;
      previous.unwatch();
      previous.unscan();
      return { ok: true, changed: true, root: ws.root, notes: ws.vault.size };
    }),
  );

  /** Trigger a .petal sweep on demand (uses the running scanner, else settings roots for a one-shot). */
  app.post("/api/scan", async (req, reply) => {
    const r = ws.scanner ? await ws.scanner.sweep() : await ws.scan({ once: true });
    if (!r) return reply.status(400).send({ error: "No petal roots configured" });
    return r;
  });

  app.get<{ Querystring: { tag?: string } }>("/api/notes", { schema: { querystring: query({ tag: str }) } }, async (req) =>
    ws.vault
      .notes()
      .filter((n) => !req.query.tag || n.tags.includes(req.query.tag))
      .sort((a, b) => a.title.localeCompare(b.title))
      .map((n) => noteSummary(n.id)),
  );

  app.get<{ Params: { id: string } }>("/api/notes/:id", { schema: { params: idParams } }, async (req) => {
    const n = mustNote(req.params.id);
    return { ...noteSummary(n.id), fields: n.fields, body: n.body, raw: n.raw, links: n.links, headings: n.headings };
  });

  app.post<{ Body: { title: string; body?: string; tags?: string[]; aliases?: string[]; fields?: Record<string, FieldValue>; folder?: string; template?: string } }>(
    "/api/notes",
    {
      schema: {
        body: body(
          { title: { type: "string", minLength: 1, pattern: "\\S" }, body: str, tags: strArr, aliases: strArr, fields: obj, folder: str, template: str },
          ["title"],
        ),
      },
    },
    async (req, reply) => {
      const n = await ws.createNote(req.body);
      return reply.status(201).send(noteSummary(n.id));
    },
  );

  app.put<{ Params: { id: string }; Body: { raw?: string; body?: string; fields?: Record<string, FieldValue | null> } }>(
    "/api/notes/:id",
    { schema: { params: idParams, body: body({ raw: str, body: str, fields: obj }) } },
    async (req) => {
      const n = mustNote(req.params.id);
      const updated = req.body.raw !== undefined ? await ws.vault.writeRaw(n.id, req.body.raw) : await ws.vault.update(n.id, { body: req.body.body, fields: req.body.fields });
      return noteSummary(updated.id);
    },
  );

  app.delete<{ Params: { id: string } }>("/api/notes/:id", { schema: { params: idParams } }, async (req, reply) => {
    await ws.vault.delete(mustNote(req.params.id).id);
    return reply.status(204).send();
  });

  app.post<{ Params: { id: string }; Body: { title: string; keepAlias?: boolean; updateLinks?: boolean } }>(
    "/api/notes/:id/rename",
    {
      schema: {
        params: idParams,
        body: body({ title: { type: "string", minLength: 1, pattern: "\\S" }, keepAlias: { type: "boolean" }, updateLinks: { type: "boolean" } }, ["title"]),
      },
    },
    async (req) => {
      const n = await ws.vault.rename(mustNote(req.params.id).id, req.body.title, req.body);
      return noteSummary(n.id);
    },
  );

  app.post<{ Params: { id: string }; Body: { folder: string } }>(
    "/api/notes/:id/move",
    { schema: { params: idParams, body: body({ folder: str }, ["folder"]) } },
    async (req) => {
      const n = await ws.vault.move(mustNote(req.params.id).id, req.body.folder);
      return noteSummary(n.id);
    },
  );

  /** Toggle the `- [ ]` checkbox on a 0-based body line. */
  app.post<{ Params: { id: string }; Body: { line: number } }>(
    "/api/notes/:id/tasks",
    { schema: { params: idParams, body: body({ line: { type: "integer", minimum: 0 } }, ["line"]) } },
    async (req) => {
      const n = mustNote(req.params.id);
      let toggled: string;
      try {
        toggled = toggleTask(n.body, req.body.line);
      } catch (e) {
        throw Object.assign(e as Error, { statusCode: 400 });
      }
      await ws.vault.writeRaw(n.id, n.raw.slice(0, n.raw.length - n.body.length) + toggled);
      return { ok: true };
    },
  );

  app.get<{ Params: { id: string } }>("/api/notes/:id/connections", { schema: { params: idParams } }, async (req) => ws.connections(mustNote(req.params.id).id));

  app.get("/api/tree", async () => ws.tree());
  app.get("/api/tags", async () => ws.tags());

  app.get<{ Params: { "*": string } }>("/api/files/*", { schema: { params: { type: "object", properties: { "*": str } } } }, async (req, reply) => {
    let file: string;
    try {
      file = decodeURIComponent(req.params["*"]);
    } catch {
      throw Object.assign(new Error(`Invalid file path: ${req.params["*"]}`), { statusCode: 400 });
    }
    let data: Uint8Array;
    try {
      data = await ws.readFile(file);
    } catch (e) {
      const err = e as Error & { statusCode?: number };
      err.statusCode ??= /escapes|invalid path/i.test(err.message) ? 400 : 404;
      throw err;
    }
    const ext = file.split(".").pop()?.toLowerCase() ?? "";
    return reply
      .type(MIME[ext] ?? "application/octet-stream")
      .header("cache-control", "no-cache")
      .header("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'; sandbox")
      .send(Buffer.from(data));
  });

  app.post<{ Body: { name: string; data: string; folder?: string } }>(
    "/api/attachments",
    { schema: { body: body({ name: { type: "string", minLength: 1 }, data: { type: "string", minLength: 1 }, folder: str }, ["name", "data"]) } },
    async (req, reply) => {
      const b64 = req.body.data.replace(/\s+/g, "");
      // Base64 strings are a multiple of 4 with padding, or 2–3 mod 4 without; mod 4 == 1 can never decode.
      if (!/^[A-Za-z0-9+/]*={0,2}$/.test(b64) || b64.length % 4 === 1) return reply.status(400).send({ error: "data must be valid base64" });
      const bytes = Buffer.from(b64, "base64");
      if (bytes.byteLength > maxAttachmentBytes) return reply.status(413).send({ error: `Attachment exceeds the ${maxAttachmentBytes}-byte limit` });
      const file = await ws.saveAttachment(req.body.name, new Uint8Array(bytes), req.body.folder);
      return reply.status(201).send({ path: file });
    },
  );

  app.post<{ Body: { from: string; to: string } }>(
    "/api/files/move",
    { schema: { body: body({ from: str, to: str }, ["from", "to"]) } },
    async (req) => ({ path: await ws.movePath(req.body.from, req.body.to) }),
  );
  app.delete<{ Querystring: { path: string } }>("/api/files", { schema: { querystring: query({ path: str }, ["path"]) } }, async (req, reply) => {
    await ws.deleteFile(req.query.path);
    return reply.status(204).send();
  });
  app.post<{ Body: { path: string } }>("/api/folders", { schema: { body: body({ path: str }, ["path"]) } }, async (req, reply) => {
    await ws.createFolder(req.body.path);
    return reply.status(201).send({ path: req.body.path });
  });
  app.delete<{ Querystring: { path: string } }>("/api/folders", { schema: { querystring: query({ path: str }, ["path"]) } }, async (req, reply) => {
    await ws.deleteFolder(req.query.path);
    return reply.status(204).send();
  });

  app.get("/api/settings", async () => ws.settings);
  app.put<{ Body: Partial<VaultSettings> }>(
    "/api/settings",
    {
      schema: {
        body: body({
          dailyFolder: str,
          dailyFormat: str,
          dailyTemplate: str,
          templatesFolder: str,
          attachmentsFolder: str,
          newNoteFolder: str,
          bookmarks: strArr,
        }),
      },
    },
    async (req) => ws.saveSettings(req.body),
  );

  app.post<{ Body: { date?: string } }>("/api/daily", { schema: { body: body({ date: str }) } }, async (req) => noteSummary((await ws.daily(req.body.date)).id));
  app.get("/api/templates", async () => ws.templates());
  app.post<{ Params: { id: string }; Body: { title?: string } }>(
    "/api/templates/:id/apply",
    { schema: { params: idParams, body: body({ title: str }) } },
    async (req) => ws.applyTemplate(req.params.id, { title: req.body.title ?? "" }),
  );

  /** Rendered note by id, title or alias. */
  app.get<{ Params: { target: string } }>("/api/pages/:target", { schema: { params: { type: "object", properties: { target: str }, required: ["target"] } } }, async (req) =>
    ws.page(req.params.target),
  );

  app.post<{ Body: { markdown: string; noteId?: string; lineOffset?: number } }>(
    "/api/preview",
    { schema: { body: body({ markdown: str, noteId: str, lineOffset: { type: "integer", minimum: 0 } }, ["markdown"]) } },
    async (req) => ({ html: ws.renderer.renderMarkdown(req.body.markdown, req.body.noteId, req.body.lineOffset ?? 0) }),
  );

  app.get<{ Querystring: { q?: string; limit?: string; offset?: string } }>(
    "/api/search",
    { schema: { querystring: query({ q: str, limit: str, offset: str }) } },
    async (req) => ws.search.search(req.query.q ?? "", { limit: intParam(req.query.limit, 50, 1, 1000), offset: intParam(req.query.offset, 0, 0, 1_000_000) }),
  );

  app.get<{ Querystring: { q?: string; limit?: string } }>("/api/suggest", { schema: { querystring: query({ q: str, limit: str }) } }, async (req) =>
    ws.search.suggest(req.query.q ?? "", intParam(req.query.limit, 10, 1, 100)),
  );

  app.get<{ Querystring: { id?: string; depth?: string; format?: string } }>(
    "/api/graph",
    { schema: { querystring: query({ id: str, depth: str, format: str }) } },
    async (req, reply) => {
      const g = req.query.id ? ws.graph.neighborhood(mustNote(req.query.id).id, intParam(req.query.depth, 1, 0, 16), { includeMissing: true }) : ws.graph.toJSON();
      if (req.query.format === "dot") return reply.type("text/vnd.graphviz").send(ws.graph.toDot(g));
      if (req.query.format === "mermaid") return reply.type("text/plain").send(ws.graph.toMermaid(g));
      return g;
    },
  );

  app.get<{ Params: { id: string } }>("/api/notes/:id/backlinks", { schema: { params: idParams } }, async (req) => ws.graph.backlinks(mustNote(req.params.id).id));

  app.get<{ Params: { id: string } }>("/api/notes/:id/variables", { schema: { params: idParams } }, async (req) => {
    const n = mustNote(req.params.id);
    return { fields: ws.variables.fields(n.id).map((f) => ({ ...f, value: JSON.parse(JSON.stringify(f.value)) })), ...ws.flow(n.id) };
  });

  app.post<{ Body: { noteId: string; expression: string } }>(
    "/api/evaluate",
    { schema: { body: body({ noteId: str, expression: str }, ["noteId", "expression"]) } },
    async (req) => {
      const r = ws.variables.evaluate(mustNote(req.body.noteId).id, req.body.expression);
      return { value: JSON.parse(JSON.stringify(r.value ?? null)), error: r.error };
    },
  );

  app.get("/api/health", async () => ws.health());
  app.get("/api/redlinks", async () => ws.graph.redLinks());

  /** Import an external Markdown file into the vault (desktop "Open with GNote"). */
  app.post<{ Body: { path: string; folder?: string } }>(
    "/api/import-file",
    { schema: { body: body({ path: { type: "string", minLength: 1 }, folder: str }, ["path"]) } },
    async (req) => tryBadRequest(async () => noteSummary((await ws.importFile(req.body.path, req.body.folder)).id)),
  );

  app.post<{ Body: { text: string; format: string; options?: ImportOptions } }>(
    "/api/import",
    { schema: { body: body({ text: str, format: str, options: obj }, ["text", "format"]) } },
    async (req) => tryBadRequest(() => ws.importDataset(req.body.text, req.body.format, req.body.options)),
  );

  app.post<{ Body: { text: string; format: string } }>("/api/datasets/preview", { schema: { body: body({ text: str, format: str }, ["text", "format"]) } }, async (req) => {
    const rows = await tryBadRequest(() => getCodec(req.body.format).parse(req.body.text));
    return { rows: rows.slice(0, 50), total: rows.length, columns: [...new Set(rows.flatMap((r) => Object.keys(r)))] };
  });

  app.get<{ Querystring: { q?: string; format?: string; columns?: string; body?: string; raw?: string } }>(
    "/api/export",
    { schema: { querystring: query({ q: str, format: str, columns: str, body: str, raw: str }) } },
    async (req, reply) => {
      const format = req.query.format ?? "json";
      const codec = await tryBadRequest(() => getCodec(format));
      const text = ws.exportDataset(req.query.q ?? "", format, {
        columns: req.query.columns ? req.query.columns.split(",").map((c) => c.trim()) : undefined,
        includeBody: req.query.body === "1" || req.query.body === "true",
        raw: req.query.raw === "1" || req.query.raw === "true",
      });
      return reply.type(codec.mediaType).header("content-disposition", `attachment; filename="gnote-export${codec.extensions[0]}"`).send(text);
    },
  );

  /** Server-sent events so UIs refresh when notes change (including external edits). */
  app.get("/api/events", (req, reply) => {
    reply.raw.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-cache",
      connection: "keep-alive",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    });
    reply.raw.write(": connected\n\n");
    const off = ws.onChange((changed) => reply.raw.write(`data: ${JSON.stringify({ changed })}\n\n`));
    const ping = setInterval(() => reply.raw.write(": ping\n\n"), 25_000);
    req.raw.on("close", () => {
      off();
      clearInterval(ping);
    });
  });

  if (opts.webRoot && existsSync(path.join(opts.webRoot, "index.html"))) {
    await app.register(fastifyStatic, { root: path.resolve(opts.webRoot) });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith("/api/")) return reply.status(404).send({ error: "Not found" });
      return reply.sendFile("index.html");
    });
  }

  return app;
}
