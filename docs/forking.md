# Forking and Extending GNote

GNote is designed to be forked. The safest changes happen at a named seam; the riskiest changes alter Markdown semantics or vault identity.

## Good fork targets

### Re-skin or replace the UI

Start in `packages/web`. The web app talks to the HTTP API and does not own vault storage rules. A fork can replace React with another UI while keeping `server`, `workspace`, and the Markdown semantics unchanged.

### Add a dataset format

Start in `packages/datasets`. Implement the codec shape used by existing CSV/JSON/YAML codecs, add import/export tests, and keep note field conversion in the dataset layer rather than the UI.

### Swap search or graph internals

Start in `packages/search` or `packages/graph`. Keep their inputs and outputs compatible with `workspace` and `render`, then run the workspace and server tests.

### Add a storage backend

`Storage` is the intended port. The current filesystem implementation still lives in `core`, so a serious storage fork should first extract it into a storage adapter package, then implement the same contract for the new backend.

### Build a new entry point

Compose `Workspace` and only the capabilities you need. Do not fork `web` or `server` just to change CLI output; add the behavior at the application layer and expose it through the new entry point.

## Fork safety rules

- Do not change note id stability, rename behavior, or frontmatter compatibility casually. Those are data-compatibility changes.
- Do not let an engine read files directly; go through `Storage`.
- Do not let the web UI become a second source of truth for vault state.
- Do not make `core`, engines, or `workspace` depend on Electron, Fastify, Vite, React, or CLI libraries.
- Keep external-source scanning optional. A normal Markdown vault should never require `.petal` directories.
- Keep generated/indexed state disposable. Anything that cannot be rebuilt from Markdown needs an explicit ADR.

## Suggested first contribution

1. Fork and clone the repository.
2. Run `npm install`, then `npm run verify`.
3. Open `ARCHITECTURE.md` and pick the smallest seam for the change.
4. Add a failing test at that layer.
5. Make the smallest change that satisfies it.
6. Run `npm run verify` again and describe the architectural boundary touched in the PR.

## What is intentionally not stable yet

- Internal class names and file layout may change during boundary cleanup.
- The HTTP DTOs are route-defined until a formal contracts package or OpenAPI schema exists.
- Electron update/publish behavior is experimental.
- The `.petal` external-source scanner is a workspace feature, not a general plugin API.
