import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Command } from "commander";
import { serializeNote } from "@gnote/core";
import { convert, codecs, type ImportOptions } from "@gnote/datasets";
import { Workspace } from "@gnote/workspace";
import { createServer } from "@gnote/server";

const out = (s: string): void => {
  process.stdout.write(s.endsWith("\n") ? s : s + "\n");
};
const json = (v: unknown): void => out(JSON.stringify(v, null, 2));
const list = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

function htmlToText(html: string): string {
  return html
    .replace(/<h(\d)[^>]*>/g, (_m, l) => "\n" + "#".repeat(Number(l)) + " ")
    .replace(/<\/(p|h\d|li|tr|div|pre)>/g, "\n")
    .replace(/<li>/g, "  • ")
    .replace(/<a class="wikilink new"[^>]*>(.*?)<\/a>/g, "$1(?)")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const pkg = JSON.parse(readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../package.json"), "utf8")) as { version: string };

export function buildCli(): Command {
  const program = new Command("gnote")
    .description("A modular, portable Zettelkasten for engineers")
    .version(pkg.version, "-V, --version")
    .option("-v, --vault <dir>", "vault directory (or set GNOTE_VAULT)", process.env.GNOTE_VAULT ?? ".")
    .option("--json", "machine-readable output");

  const open = () => Workspace.open(path.resolve(program.opts().vault));
  const asJson = () => Boolean(program.opts().json);
  const must = (ws: Workspace, target: string) => {
    const n = ws.note(target);
    if (!n) throw new Error(`No note matches "${target}"`);
    return n;
  };

  program
    .command("init [dir]")
    .description("create a new vault with a welcome note")
    .action(async (dir?: string) => {
      const root = path.resolve(dir ?? program.opts().vault);
      mkdirSync(root, { recursive: true });
      const file = path.join(root, "welcome.md");
      if (!existsSync(file)) {
        writeFileSync(
          file,
          serializeNote(
            { id: "welcome", title: "Welcome", tags: ["meta"] },
            "Start linking: [[My First Note]] is a red link until you create it.\n\nRun `gnote serve` to browse this vault as a wiki.\n",
          ),
        );
      }
      out(`Vault ready at ${root}`);
    });

  program
    .command("new <title>")
    .description("create a note")
    .option("-t, --tags <tags>", "comma-separated tags")
    .option("-f, --folder <folder>", "folder inside the vault")
    .option("-b, --body <text>", "body text (or pipe it on stdin)")
    .option("-s, --set <key=value...>", "set fields")
    .action(async (title: string, o) => {
      const ws = await open();
      let body = o.body as string | undefined;
      if (body === undefined && !process.stdin.isTTY) body = readFileSync(0, "utf8");
      const fields = Object.fromEntries(((o.set as string[]) ?? []).map((kv) => {
        const i = kv.indexOf("=");
        const v = kv.slice(i + 1);
        return [kv.slice(0, i), v !== "" && !Number.isNaN(Number(v)) ? Number(v) : v];
      }));
      const n = await ws.vault.create({ title, body: body ?? "", tags: o.tags ? list(o.tags) : undefined, folder: o.folder, fields });
      asJson() ? json({ id: n.id, path: n.path }) : out(`${n.id}  ${n.path}`);
    });

  program
    .command("capture [text...]")
    .alias("q")
    .description("quick-capture an unorganized note into the inbox (args or piped stdin)")
    .option("--title <title>", "note title (default: first words of the text)")
    .option("-t, --tags <tags>", "comma-separated tags", "inbox")
    .option("-f, --folder <folder>", "folder inside the vault", "inbox")
    .action(async (text: string[], o) => {
      const ws = await open();
      let body = (text ?? []).join(" ").trim();
      if (!body && !process.stdin.isTTY) body = readFileSync(0, "utf8").trim();
      const firstLine = (body.split("\n")[0] ?? "").replace(/[#*_`>[\]()]/g, "").trim();
      const title = (o.title as string | undefined)?.trim()
        || firstLine.slice(0, 60).trim()
        || (body ? new Date().toISOString().slice(0, 16).replace("T", " ") : "");
      if (!title) throw new Error("Nothing to capture — pass text or pipe it on stdin");
      const n = await ws.vault.create({ title, body, tags: list(o.tags), folder: o.folder });
      asJson() ? json({ id: n.id, path: n.path, title: n.title }) : out(`${n.id}  ${n.path}`);
    });

  program
    .command("list")
    .alias("ls")
    .description("list notes")
    .option("-t, --tag <tag>")
    .action(async (o) => {
      const ws = await open();
      const notes = ws.vault.notes().filter((n) => !o.tag || n.tags.includes(o.tag)).sort((a, b) => a.title.localeCompare(b.title));
      if (asJson()) return json(notes.map((n) => ({ id: n.id, title: n.title, path: n.path, tags: n.tags })));
      for (const n of notes) out(`${n.title.padEnd(40)} ${n.path}${n.tags.length ? "  #" + n.tags.join(" #") : ""}`);
    });

  program
    .command("show <note>")
    .description("print a note (rendered text by default)")
    .option("-r, --raw", "print the Markdown source")
    .option("--html", "print rendered HTML")
    .action(async (target: string, o) => {
      const ws = await open();
      const n = must(ws, target);
      if (o.raw) return out(n.raw);
      const page = ws.page(n.id);
      if (!page.exists) return;
      if (asJson()) return json(page);
      if (o.html) return out(page.html);
      out(`${page.title}\n${"=".repeat(page.title.length)}`);
      if (page.redirectedFrom) out(`(Redirected from ${page.redirectedFrom})`);
      for (const r of page.infobox) out(`  ${r.label}: ${htmlToText(r.html)}${r.computed ? "  ƒ" : ""}`);
      out("\n" + htmlToText(page.html));
      if (page.categories.length) out(`\nCategories: ${page.categories.join(", ")}`);
      if (page.backlinks.length) out(`What links here: ${page.backlinks.map((b) => b.title).join(", ")}`);
    });

  program
    .command("search <query...>")
    .alias("s")
    .description('search notes, e.g. gnote search pump tag:equipment "flow_rate>=100"')
    .option("-n, --limit <n>", "max results", "20")
    .action(async (q: string[], o) => {
      const ws = await open();
      const r = ws.search.search(q.join(" "), { limit: Number(o.limit) });
      if (asJson()) return json(r);
      for (const h of r.hits) out(`${h.title}  (${h.path})\n    ${h.snippet}`);
      out(`${r.total} result(s)`);
    });

  program
    .command("links <note>")
    .description("outgoing links and backlinks of a note")
    .action(async (target: string) => {
      const ws = await open();
      const n = must(ws, target);
      const outgoing = ws.graph.outgoing(n.id);
      const back = ws.graph.backlinks(n.id);
      if (asJson()) return json({ outgoing, backlinks: back });
      const t = (id?: string) => (id ? ws.vault.get(id)?.title ?? id : "");
      out("Links to:");
      for (const e of outgoing) out(`  ${e.kind === "body" ? "" : `[${e.kind}] `}${e.to ? t(e.to) : `${e.target} (missing)`}${e.embed ? " (embedded)" : ""}`);
      out("What links here:");
      for (const e of back) out(`  ${e.kind === "body" ? "" : `[${e.kind}] `}${t(e.from)}`);
    });

  program
    .command("graph [note]")
    .description("export the link graph (whole vault or a neighbourhood)")
    .option("-d, --depth <n>", "neighbourhood depth", "1")
    .option("-f, --format <fmt>", "json | dot | mermaid", "json")
    .action(async (target: string | undefined, o) => {
      const ws = await open();
      const g = target ? ws.graph.neighborhood(must(ws, target).id, Number(o.depth), { includeMissing: true }) : ws.graph.toJSON();
      out(o.format === "dot" ? ws.graph.toDot(g) : o.format === "mermaid" ? ws.graph.toMermaid(g) : JSON.stringify(g, null, 2));
    });

  program
    .command("rename <note> <newTitle>")
    .description("rename a note and update every reference to it")
    .option("--no-alias", "don't keep the old title as an alias")
    .action(async (target: string, title: string, o) => {
      const ws = await open();
      const before = ws.vault.referrers(must(ws, target).id).length;
      const n = await ws.vault.rename(must(ws, target).id, title, { keepAlias: o.alias });
      out(`Renamed to "${n.title}" (${n.path}); updated ${before} referencing note(s).`);
    });

  program
    .command("vars <note>")
    .description("show a note's variables, computed values and variable flow")
    .option("-e, --eval <expr>", "evaluate an expression in the note's context")
    .action(async (target: string, o) => {
      const ws = await open();
      const n = must(ws, target);
      if (o.eval) {
        const r = ws.variables.evaluate(n.id, o.eval);
        if (r.error) process.exitCode = 1;
        return out(r.error ?? JSON.stringify(r.value));
      }
      const fields = ws.variables.fields(n.id);
      const flow = ws.flow(n.id);
      if (asJson()) return json({ fields, ...flow });
      const t = (id: string) => ws.vault.get(id)?.title ?? id;
      for (const f of fields) out(`${f.name.padEnd(20)} ${f.error ?? JSON.stringify(f.value)}${f.computed ? `   ƒ = ${f.expression!.trim()}` : ""}`);
      if (flow.upstream.length) out(`\nReads from: ${flow.upstream.map((e) => `${t(e.from)} (${e.fields.join(", ")})`).join("; ")}`);
      if (flow.downstream.length) out(`Read by:    ${flow.downstream.map((e) => `${t(e.to)} (${e.fields.join(", ")})`).join("; ")}`);
      if (flow.impact.length) out(`Impact:     ${flow.impact.map(t).join(", ")}`);
    });

  program
    .command("check")
    .description("report red links, orphans, duplicate titles and variable errors")
    .action(async () => {
      const ws = await open();
      const h = ws.health();
      if (asJson()) return json(h);
      const t = (id: string) => ws.vault.get(id)?.title ?? id;
      out(`${h.notes} notes, ${h.links} links`);
      out(`Red links (${h.redLinks.length}):`);
      for (const r of h.redLinks) out(`  ${r.target}  ← ${r.from.map(t).join(", ")}`);
      out(`Orphans (${h.orphans.length}): ${h.orphans.map(t).join(", ")}`);
      out(`Duplicate titles (${h.duplicateTitles.length}): ${h.duplicateTitles.map((d) => d.title).join(", ")}`);
      out(`Variable errors (${h.variableErrors.length}):`);
      for (const e of h.variableErrors) out(`  ${t(e.id)}${e.field ? "." + e.field : ""}: ${e.error}`);
      if (h.variableErrors.length) process.exitCode = 1;
    });

  program
    .command("import <file>")
    .description(`import a dataset as notes (${codecs().map((c) => c.name).join(", ")})`)
    .option("-f, --format <fmt>", "override format detection")
    .option("--title <colOrTemplate>", "title column or {{template}}")
    .option("--body <template>", "body template; @file reads it from a file")
    .option("--key <column>", "upsert key column")
    .option("--links <cols>", "columns to turn into [[links]]")
    .option("--tags <tags>", "tags for every note ({{column}} allowed)")
    .option("--folder <folder>")
    .option("--columns <cols>", "only keep these columns")
    .option("--dry-run", "show the plan without writing")
    .action(async (file: string, o) => {
      const ws = await open();
      const text = file === "-" ? readFileSync(0, "utf8") : readFileSync(file, "utf8");
      const body = o.body?.startsWith("@") ? readFileSync(o.body.slice(1), "utf8") : o.body;
      const opts: ImportOptions = {
        title: o.title,
        body,
        key: o.key,
        links: o.links ? list(o.links) : undefined,
        tags: o.tags ? list(o.tags) : undefined,
        folder: o.folder,
        columns: o.columns ? list(o.columns) : undefined,
        dryRun: o.dryRun,
        fields: { source: path.basename(file) },
      };
      const plan = await ws.importDataset(text, o.format ?? file, opts);
      if (asJson()) return json(plan);
      for (const p of plan) out(`${p.action.padEnd(7)} ${p.title}`);
      const count = (a: string) => plan.filter((p) => p.action === a).length;
      out(`${o.dryRun ? "[dry run] " : ""}${count("create")} created, ${count("update")} updated, ${count("skip")} unchanged`);
    });

  program
    .command("export [query...]")
    .description("export notes matching a query as a dataset")
    .option("-f, --format <fmt>", "output format", "json")
    .option("-o, --out <file>", "write to a file (format inferred from extension)")
    .option("--columns <cols>")
    .option("--body", "include note bodies")
    .option("--raw", "export =expressions instead of computed values")
    .action(async (q: string[], o) => {
      const ws = await open();
      const format = o.out && !process.argv.includes("-f") && !process.argv.includes("--format") ? o.out : o.format;
      const text = ws.exportDataset(q.join(" "), format, { columns: o.columns ? list(o.columns) : undefined, includeBody: o.body, raw: o.raw });
      if (o.out) {
        writeFileSync(o.out, text);
        out(`Wrote ${o.out}`);
      } else process.stdout.write(text);
    });

  program
    .command("convert <input> <output>")
    .description("convert a dataset between formats (formats inferred from extensions; '-' for stdin/stdout with --from/--to)")
    .option("--from <fmt>")
    .option("--to <fmt>")
    .action((input: string, output: string, o) => {
      const text = input === "-" ? readFileSync(0, "utf8") : readFileSync(input, "utf8");
      const result = convert(text, o.from ?? input, o.to ?? output);
      if (output === "-") process.stdout.write(result);
      else writeFileSync(output, result);
    });

  program
    .command("scan [roots...]")
    .description('ingest .petal/**/*.md drops from repos into the vault ("petal/<repo>/…")')
    .option("-d, --dest <folder>", "vault folder for ingested notes", "petal")
    .option("-w, --watch", "keep scanning continuously (used with serve otherwise)")
    .option("--save", "remember these roots in .gnote/settings.json")
    .action(async (roots: string[], o) => {
      const ws = await open();
      if (o.save && roots.length) await ws.saveSettings({ petalRoots: roots });
      const r = await ws.scan({ roots, destFolder: o.dest, once: !o.watch });
      if (asJson()) return json(r);
      if (!r) return out("No petal roots configured (pass roots or --save them first).");
      out(`Scanned ${r.dirs.length} .petal dir(s): ${r.imported.length} imported, ${r.updated.length} updated, ${r.removed.length} removed`);
      for (const e of r.errors) out(`  error: ${e}`);
      if (o.watch) out("Watching .petal dirs — Ctrl+C to stop.");
    });

  program
    .command("serve [vault]")
    .description("serve the web app and HTTP API (vault defaults to --vault / GNOTE_VAULT / .)")
    .option("-p, --port <port>", "port", process.env.PORT ?? "4321")
    .option("-H, --host <host>", "host", "127.0.0.1")
    .option("--no-watch", "don't watch the vault for external changes")
    .option("--petal <roots>", "comma-separated repo roots to scan for .petal drops (or set petalRoots in settings)")
    .action(async (vault: string | undefined, o) => {
      const ws = vault ? await Workspace.open(path.resolve(vault)) : await open();
      if (o.watch) ws.watch();
      const sweep = await ws.scan({ roots: o.petal ? list(o.petal) : undefined }).catch(() => undefined);
      const petal = sweep ? ` · petal: ${sweep.dirs.length} dir(s), ${sweep.imported.length} imported` : "";
      const here = path.dirname(fileURLToPath(import.meta.url));
      const webRoot = [path.resolve(here, "../../web/dist"), path.resolve(here, "../web")].find((p) => existsSync(path.join(p, "index.html")));
      const app = await createServer(ws, {
        webRoot,
        // /api/context lets the deck point this server at the active project —
        // docs are then edited in place instead of imported into a petal/ folder.
        openWorkspace: async (root) => {
          const next = await Workspace.open(root);
          if (o.watch) next.watch();
          return next;
        },
      });
      await app.listen({ port: Number(o.port), host: o.host });
      out(`GNote serving ${ws.root} (${ws.vault.size} notes) at http://${o.host}:${o.port}${petal}${webRoot ? "" : "  [API only: run `npm run build` for the web UI]"}`);
    });

  return program;
}
