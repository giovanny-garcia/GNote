# Contributing to GNote

Thanks for your interest in contributing! GNote is an npm-workspaces monorepo
written in TypeScript (ESM, NodeNext). This document covers how to get set up
and what we expect from pull requests. Read [ARCHITECTURE.md](ARCHITECTURE.md)
before changing package boundaries, storage, or API contracts.

## Prerequisites

- Node.js 22.12 or newer
- npm 10 or newer (ships with Node 22)

## Getting started

```bash
git clone https://github.com/giovanny-garcia/GNote.git
cd GNote
npm install
npm run build
```

Useful commands:

```bash
npm run arch:check   # enforce internal package boundaries
npm run build        # compile all packages + the web UI
npm test             # run the vitest suite across all packages
npm run typecheck    # type-check everything without emitting
npm run verify       # architecture + typecheck + tests + build
npm run gnote        # run the CLI from source via tsx
npm run dev          # live web UI and API using a persistent scratch vault
```

See the [development loop](docs/development-loop.md) for dev preview, bug triage,
and release checks. See the [roadmap](ROADMAP.md) for the 1.0 scope.

## Monorepo layout

```
packages/
  core       Note model, Markdown+frontmatter parser, Storage interface, Vault
  graph      backlinks, typed relations, red links, neighbourhoods, DOT/Mermaid
  search     MiniSearch full-text search + structured query language
  variables  expression language, computed fields, cross-note references
  datasets   pluggable codecs, rows <-> notes import/export
  render     markdown-it renderer (wikilinks, transclusion, callouts, tasks)
  workspace  composition root: keeps every index in sync, watches the vault
  server     Fastify REST API + SSE change feed, serves the web UI
  cli        commander CLI (`gnote`)
  web        React + Vite UI
  desktop    Electron shell + installer packaging
```

Entry points may depend inward toward `core`; packages closer to `core` may not
depend on entry points. Keep collaboration behind small interfaces. The
Markdown files are always the source of truth; every index is held in memory
and rebuilt from them.

## Commit messages

We use [Conventional Commits](https://www.conventionalcommits.org/). Every
commit subject must be:

```
type: description
```

Allowed types: `feat`, `fix`, `chore`, `docs`, `test`, `refactor`, `perf`.

Examples:

- `feat: add vault search indexer`
- `fix: handle missing frontmatter`
- `docs: document dataset export formats`

## Pull request workflow

1. Fork the repository and create a branch from `master`.
2. Make your change. Add or update tests where it makes sense.
3. Before opening the PR, make sure these pass locally:
   - `npm run arch:check`
   - `npm run build`
   - `npm test`
   - `npm run typecheck`
4. If you changed a package boundary, storage rule, or public API, add or
   update an ADR in `docs/adr/`.
5. Open a pull request against `master` and fill in the PR template.
6. A maintainer will review your PR. Please keep the scope focused — smaller
   PRs get reviewed and merged faster.

## Code style

- TypeScript, ESM, NodeNext module resolution.
- Two-space indent, LF line endings (see `.editorconfig`).
- Keep code compact and follow the conventions of the package you're editing.
- Don't add comments unless they're needed to explain non-obvious behavior.

## Reporting issues

- **Bugs and feature requests**: open an issue using the provided templates.
- **Security vulnerabilities**: please report them privately — see
  [SECURITY.md](SECURITY.md).
