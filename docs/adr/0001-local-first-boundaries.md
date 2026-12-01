# ADR 0001: Local-first boundaries and maintainer-in-the-loop development

- **Status:** Accepted
- **Date:** 2026-11-30

## Context

GNote is intended to be forkable open-source software, not an opaque collection of ad hoc prototypes. Vault files need to remain useful outside the app, and contributors need to know which parts are stable contracts versus replaceable implementation details.

The codebase already has useful package seams, but some boundaries are still convenient rather than strict. Without explicit rules, `workspace`, `server`, and `core` can gradually absorb unrelated responsibilities.

## Decision

1. Treat Markdown files as the only durable source of truth.
2. Keep the package direction fixed:

   ```text
   apps → workspace → capability engines → core
   ```

3. Declare every internal package dependency in the consuming package's `package.json`; `npm run arch:check` rejects undeclared or upward imports.
4. Treat storage, rendering, dataset codecs, transport, and desktop packaging as replaceable seams.
5. Use a maintainer-in-the-loop workflow: document intent, choose a seam, prove the invariant, run verification, then review the resulting d
