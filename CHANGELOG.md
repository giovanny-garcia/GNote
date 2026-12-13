# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.3.2] - 2026-12-13

### Added

- A persistent top-right toggle for collapsing and reopening the right sidebar.
- A persistent Word wrap toggle in the note header for editing and reading.
- A **GNote Examples** folder with a linked feature tour and sample CSV, plus reusable templates in the **templates** folder on first launch.

### Fixed

- Show a leading Markdown heading only once in the editor when it matches the note title.
- Seed bundled examples only when the vault is empty.

## [0.3.1] - 2026-12-13

### Fixed

- Keep note properties read-only in Live Preview and Source Mode. Selecting,
  replacing, or deleting the note body preserves its YAML frontmatter.

## [0.3.0] - 2026-11-30

### Added

- Public architecture guide, ADR workflow, fork guide, and maintainer-in-the-loop
  development checklist.
- `npm run arch:check` and `npm run verify` to enforce package boundaries and
  run the standard verification gates.
- External Markdown file import for "Open with GNote" desktop workflows.
- GitHub Actions coverage on Ubuntu and Windows with high-severity audit checks.

### Changed

- Upgraded the Electron desktop runtime and aligned development on Node.js 22.12+.
- Polished graph layout, graph controls, sidebar properties, search result spacing,
  file inputs, and scrollbars.
- Reworked the README, demo vault, repository metadata, and package manifests for
  public use.

### Removed

- Internal development notes and unfinished design proposals from the public tree.

## [0.2.0] - 2026-10-23

### Added

- npm-workspaces monorepo with layered `@gnote/*` packages:
  - `@gnote/core` — note model, Markdown+YAML frontmatter parser, pluggable
    storage (fs / memory) and the Vault (CRUD, resolve, rename-safe links).
  - `@gnote/graph` — backlinks, red links, typed relations, neighbourhoods,
    paths, DOT/Mermaid export.
  - `@gnote/search` — ranked MiniSearch full-text search with a structured
    query language (`tag:`, `path:`, `links-to:`, `is:orphan`, field filters).
  - `@gnote/variables` — frontmatter fields as variables, `=expressions`,
    cross-note `[[Note]].field` references, `{{interpolation}}` and dependency
    flow with `#CYCLE`/`#REF` reporting.
  - `@gnote/datasets` — CSV/TSV/JSON/JSONL/YAML/Markdown codecs and
    rows <-> notes import/export with upsert.
  - `@gnote/render` — markdown-it based wiki-style HTML: infobox, TOC,
    categories, "What links here", red links, transclusion, callouts, tasks,
    media embeds, query and dataset blocks.
  - `@gnote/workspace` — composition root wiring vault, graph, search,
    variables and renderer with live sync, file watching, health checks and
    dataset I/O.
- `@gnote/cli` — `gnote` command-line tool (`init`, `new`, `list`, `show`,
  `search`, `links`, `graph`, `rename`, `vars`, `check`, `import`, `export`,
  `convert`, `serve`) with `--json` output and `gnote --version`.
- `@gnote/server` — Fastify REST API, SSE change feed and static hosting for
  the web UI.
- `@gnote/web` — Obsidian-style web app: file explorer with drag-and-drop,
  tabs and split panes, CodeMirror live-preview editor with `[[link]]`/`#tag`
  completion, quick switcher, command palette, search/tags/bookmarks panes,
  backlinks and outline sidebars, interactive global and local graphs, daily
  notes, templates, and dark/light themes.
- Example vault under `examples/vault`.

### Fixed

- Retry transient filesystem errors, tolerate unreadable notes, and harden
  vault watch/save paths.
- Serve web assets that are built after the server has started.
- Refresh live-preview decorations when the vault cache loads; show tag
  suggestions on a bare `#` mid-line.
- Fix stale editor text after switching from reading view, a double rename
  on Enter, and task checkbox layout.

[Unreleased]: https://github.com/giovanny-garcia/GNote/compare/v0.3.0...HEAD
[0.3.0]: https://github.com/giovanny-garcia/GNote/releases/tag/v0.3.0
