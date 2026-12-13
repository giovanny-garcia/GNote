# GNote

> An open-source, local-first alternative to Obsidian for engineers who want powerful networked notes without giving up plain Markdown files.

GNote is a working note-taking application built around portable Markdown vaults. It combines an Obsidian-style editor with wiki links, backlinks, transclusion, ranked search, computed properties, dataset import/export, and graph views. The same TypeScript core powers a CLI, a local HTTP API, a browser-based workspace, and an Electron desktop shell.

## Screenshots

![GNote workspace with rendered Markdown, live query results, file explorer, and backlinks](docs/screenshots/workspace.png)

*The reading workspace: wiki links, live query tables, transcluded content, file explorer, and backlinks.*

![Computed properties and cross-note variable flow](docs/screenshots/variables.png)

*Frontmatter properties can be computed from other notes; the sidebar shows dependency flow and downstream impact.*

![Interactive global graph](docs/screenshots/graph.png)

*The global graph is interactive: zoom, pan, drag nodes, filter, and open notes directly.*

## Features

- **Local-first Markdown vaults** — notes are ordinary `.md` files with YAML frontmatter; no proprietary database or cloud account required.
- **Wiki-style note network** — `[[links]]`, aliases, unresolved links, backlinks, unlinked mentions, outgoing links, stable ids that survive renames, and transclusion.
- **Live Markdown workspace** — CodeMirror live preview, reading mode, tabs, split panes, quick switcher, command palette, templates, daily notes, bookmarks, tasks, callouts, highlights, comments, footnotes, and image embeds.
- **Computed properties** — frontmatter fields act as variables; expressions can read linked notes, aggregate lists, and propagate changes through a dependency graph.
- **Structured search** — full-text search plus filters for tags, paths, titles, fields, links, orphans, and broken links.
- **Dataset interchange** — import and export CSV, TSV, JSON, JSONL, YAML, and Markdown tables as notes.
- **Graph exploration** — global and local force-directed graphs with filtering and unresolved-link display.
- **Multiple interfaces** — CLI, Fastify REST API with server-sent events, React web UI, and Electron desktop shell.
- **Vault maintenance tools** — health report for red links, orphans, duplicate titles, and variable errors.

## Current status

GNote is functional and usable locally, but it is still an early personal project rather than a finished commercial-grade Obsidian replacement.

Implemented and covered by tests: vault CRUD, parsing, rename-safe links, backlinks, search, variables, datasets, the HTTP API, and the web workspace. The Electron shell can run and package the app on Windows, but the packaged update flow should still be treated as experimental.

Not built: mobile apps, multiplayer collaboration, hosted sync, end-to-end encryption, and plugin compatibility with Obsidian.

## Tech stack

- **Language:** TypeScript, ESM, Node.js 22+
- **Frontend:** React, Vite, CodeMirror 6, d3-force
- **Backend:** Fastify, server-sent events
- **Markdown/data:** markdown-it, YAML frontmatter, MiniSearch
- **Desktop:** Electron, electron-builder, electron-updater
- **Tests/build:** Vitest, TypeScript project references, npm workspaces

## Desktop starter files

The Windows release includes starter files for an empty vault. In the Files panel, open **GNote Examples / GNote Example - Start Here** for the feature tour. Open Graph to explore the links between the starter notes. Use **Templates: Create new note from template** in the command palette to start a new note from one of the bundled **GNote Template** files.

## Quick start

Requires Node.js 22.12 or newer.

```bash
git clone https://github.com/giovanny-garcia/GNote.git
cd GNote
npm install
npm run build
npm run gnote -- serve examples/vault
```

Open <http://127.0.0.1:4321>. The included `examples/vault` demo contains a small cooling-plant knowledge base that demonstrates links, computed values, datasets, queries, and the graph.

Useful development commands:

```bash
npm run arch:check   # enforce package dependency boundaries
npm test             # run the Vitest suite
npm run typecheck    # type-check all packages
npm run build        # compile packages and the web UI
npm run verify       # arch check + typecheck + tests + build
npm run dev:server   # API/server against examples/vault
npm run dev:web      # Vite dev server with /api proxy
npm run desktop      # build and launch the Electron shell
npm run dist         # build a Windows installer
```

## Markdown extensions

```markdown
---
id: pump-p-101
title: Pump P-101
aliases: [Main Pump]
tags: [component]
flow_m3h: 120
head_m: 32
efficiency: 0.78
shaft_kw: "= round(flow_m3h / 3600 * 1000 * 9.81 * head_m / efficiency / 1000, 2)"
feeds: "[[Heat Exchanger E-201]]"
---

Delivers {{flow_m3h}} m³/h and needs **{{shaft_kw}} kW**.
```

| Syntax | Meaning |
|---|---|
| `[[Note]]`, `[[Note\|label]]`, `[[Note#Section]]` | internal link, optional label or section |
| `![[Note]]`, `![[Note#Section]]` | transclude a note or section |
| `field: "[[Note]]"` | typed relation shown in backlinks |
| `field: "= expression"` | computed property |
| `{{expression}}` | inline evaluated value |
| ```` ```query ```` | live table of notes matching a search |
| ```` ```dataset csv ```` | inline dataset rendered as a table |

Expressions support arithmetic, comparisons, boolean operators, conditionals, cross-note references such as `[[Motor M-7]].rated_kw`, linked fields, list aggregation, and helper functions including `sum`, `avg`, `round`, `where`, `notes(query)`, `backlinks()`, `link(x)`, `today()`, and `days(a, b)`. Circular references render as `#CYCLE` and missing references as `#REF` instead of taking down the page.

## CLI examples

```bash
npm run gnote -- -v examples/vault list
npm run gnote -- -v examples/vault search 'tag:component cost>3000'
npm run gnote -- -v examples/vault vars "Pump P-101"
npm run gnote -- -v examples/vault graph "Pump P-101" -d 2 -f mermaid
npm run gnote -- -v examples/vault import "examples/vault/GNote Examples/datasets/GNote Example - Instruments.csv" --title "{{tag}} {{type}}" --key tag
npm run gnote -- -v examples/vault export tag:component -o components.csv --columns title,cost,shaft_kw
npm run gnote -- -v examples/vault check
```

Add `--json` for machine-readable output.

## Architecture notes

The boundary rules and fork guide live in [ARCHITECTURE.md](ARCHITECTURE.md) and [docs/forking.md](docs/forking.md).

The design decision I am most proud of is **local-first portability**: the Markdown files are always the source of truth. Search indexes, backlinks, variable dependencies, graph data, and rendered pages are derived state. They can be rebuilt from the vault at any time, so a vault remains useful with Git, a file sync service, or even a plain text editor.

That constraint shapes the monorepo:

```text
packages/
  core       note model, Markdown/frontmatter parser, storage interface, vault operations
  graph      backlinks, typed relations, red links, orphans, neighborhoods, DOT/Mermaid
  search     full-text search and structured query parsing
  variables  expression evaluation, cross-note references, dependency tracking
  datasets   pluggable row codecs and note import/export
  render     Markdown rendering, links, transclusion, tasks, callouts, query blocks
  workspace  composition root that keeps derived indexes synchronized
  server     Fastify REST API, SSE change feed, static web host
  cli        command-line interface
  web        React/CodeMirror workspace
  desktop    Electron shell and Windows packaging
```

Dependencies point downward through small interfaces. For example, the renderer receives a narrow `RenderHost` instead of the whole workspace, and vault storage is behind a `Storage` interface with filesystem and in-memory implementations. The result is easier to test and keeps the door open to alternate storage backends without rewriting the product layers.

## Security and privacy

`gnote serve` binds to localhost and has no authentication. Do not expose it directly to an untrusted network. Security reports and caveats are documented in [SECURITY.md](SECURITY.md).

## Contributing

This is a personal portfolio project, but issues and small pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, commit conventions, and the PR workflow.

## License

GNote is released under the [MIT License](LICENSE).
