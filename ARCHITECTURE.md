# GNote Architecture

GNote is a local-first Markdown knowledge base. The architectural rule that matters most is simple:

> The Markdown files are the source of truth. Every index, graph, search result, rendered page, and computed value is derived state that can be rebuilt.

That rule keeps a vault portable across Git, file sync, external editors, backups, and future GNote-compatible tools.

## Goals

- **Local-first** — no account, hosted service, or proprietary database is required for normal use.
- **Plain-data safety** — notes remain readable and writable as ordinary Markdown + YAML frontmatter.
- **Forkable boundaries** — a contributor can replace storage, search, rendering, transport, or UI without rewriting the whole app.
- **Human-in-the-loop development** — changes are intentionally small, explicit, documented, and reviewable. Automation can draft code, but a maintainer owns the design decision and verification.
- **No accidental coupling** — internal package dependencies are declared in each `package.json` and checked by `npm run arch:check`.

## Layer map

```text
┌─────────────────────────────────────────────────────────────────┐
│ Entry points                                                    │
│ cli · server · web · desktop                                    │
├─────────────────────────────────────────────────────────────────┤
│ Composition / application services                              │
│ workspace                                                       │
├─────────────────────────────────────────────────────────────────┤
│ Capability engines                                              │
│ render · datasets · search · variables · graph                  │
├─────────────────────────────────────────────────────────────────┤
│ Domain model and ports                                          │
│ core                                                            │
└─────────────────────────────────────────────────────────────────┘
```

| Layer | Packages | Responsibility |
|---|---|---|
| Domain | `core` | Note model, frontmatter/parser primitives, link syntax, vault identity rules, storage interface, filesystem/memory storage. |
| Engines | `graph`, `search`, `variables`, `datasets`, `render` | Focused capabilities over notes. Engines may depend on `core` and explicitly declared peer engines. |
| Application | `workspace` | Opens vaults, applies settings, coordinates watchers/scanners, keeps derived indexes synchronized, exposes high-level operations. |
| Entry points | `cli`, `server`, `web`, `desktop` | User-facing transports and shells. They should consume workspace/API contracts, not reimplement vault rules. |

Dependency direction is inward/downward only. Entry points may compose lower layers; lower layers must not know which app invoked them.

## Current seams

These are the intended places to extend or replace behavior:

- **`Storage` (`@gnote/core`)** — read/write/list/watch vault files. Existing implementations cover filesystem and in-memory test storage.
- **`RenderHost` (`@gnote/render`)** — narrow rendering context used instead of passing the whole workspace into the renderer.
- **Dataset codecs (`@gnote/datasets`)** — row/field conversion for CSV, TSV, JSON, JSONL, YAML, and Markdown tables.
- **Scanner (`@gnote/workspace`)** — imports external note drops while preserving provenance.
- **HTTP API (`@gnote/server`)** — the web and desktop shells talk to the same application service instead of reaching into internals.

## Human-in-the-loop workflow

Use this loop for any non-trivial change:

1. **State the intent** — issue, TODO, or ADR should explain the user-facing problem and the boundary being changed.
2. **Choose the seam** — prefer extending an existing port or package boundary over adding cross-layer imports.
3. **Prove the invariant** — add or update the smallest meaningful test: pure unit, workspace use case, API contract, or UI behavior.
4. **Run the gates** — `npm run verify` runs architecture checks, typecheck, tests, and build.
5. **Review like a maintainer** — confirm the diff is small enough to explain, the API is honest, and no private state leaked into generic code.

This is deliberately not a "generate and hope" workflow. AI assistance is welcome, but the merge decision should be based on an understandable diff and verified behavior.

## Review gates

Before merging a change, check the relevant gate:

- **Markdown/parser/vault identity** — no data loss, stable ids, rename behavior covered by tests.
- **Storage** — works through the `Storage` contract; no direct filesystem assumptions in engines.
- **Workspace orchestration** — derived state is rebuilt or invalidated predictably.
- **HTTP API** — request/response shape is documented and covered by server tests.
- **External imports** — provenance is preserved; re-import does not silently overwrite user edits.
- **UI** — consumes API/domain types; does not add a second source of truth.
- **Packaging** — desktop packaging must not make the web/server path depend on Electron.

## Known architectural debt

The current code is usable, but the target architecture is not fully finished yet. Keep these seams honest as development continues:

- `core` currently mixes the domain model, parser, vault index, and filesystem storage. A future refactor should move `FileSystemStorage` into a dedicated storage adapter package while keeping `Storage` and `MemoryStorage` in core/testing infrastructure.
- `workspace` is a broad composition root. As features grow, split cohesive use cases (note operations, imports, watch/scan, health) instead of letting it become a god object.
- API DTOs currently live beside Fastify route code. A future `@gnote/contracts` package or OpenAPI schema should become the public transport contract.
- The external-source scanner currently uses `.petal` drop directories. Keep it optional and documented; do not let it become required for normal vaults, and revisit the public naming before treating it as a stable API.
- Electron packaging is an entry point, not a dependency of the core product.

## Verification

```bash
npm run arch:check   # internal dependency direction and manifest declarations
npm run typecheck    # TypeScript project references + web
npm test             # unit/API/workspace suite
npm run build        # compile packages and web bundle
npm run verify       # all of the above
```

## Decision records

Significant design choices live in [`docs/adr`](docs/adr). Add an ADR when changing a boundary, storage rule, public API, or data compatibility guarantee.
