---
id: ghost-pointers
title: Ghost Pointers — Design
tags: [design, ghost, scanner, portability]
status: proposal
created: 2026-10-27
---

# Ghost Pointers — Design

**Problem.** GNote cross-references notes that live *outside* the vault: `.petal` drops and `docs/` in scanned repos, and eventually whole foreign vaults (a student's SSD, a USB stick). Today, disappearance is destructive — if `D:\` is unplugged, `discover()` returns nothing, every source under that root fails `seen`, and `sweep()` deletes all of its materialized notes. Unplug a drive, lose the knowledge.

**Decision.** Ghosts are **tombstone notes** — the materialized file stays in the vault with ghost frontmatter, not a separate registry. Tags, search, wikilinks, graph, and "what links here" keep working for free, and ghosts travel with the vault — a portable vault carries its knowledge and its tombstones.

## Lifecycle

```
source present   → live note (fresh content; petal_repo / petal_source set)
source vanishes  → ghost: fields written, last content + tags retained
source returns   → ghost fields cleared, content re-ingested fresh
```

On demotion the note gains:

```yaml
ghost: true
departed: offline        # | deleted — see policy below
last_seen: 2026-10-27T09:41:00Z
origin_display: D:\research\note.md      # human hint — "last seen on D:\"
origin_uri: drive://ResearchUSB/research/note.md  # stable identity
```

**Offline vs. deleted.** A root whose directory can't even be *statted* (drive unplugged, share down) → everything under it ghosts, never deletes. A file absent from a *reachable* listing → per-root `departed` policy (below). The manifest entry is **kept** in both cases — a returning source re-materializes to the same `dest`, so links never churn.

## Delete policy (configurable, per root)

`.gnote/settings.json` — `petalRoots` accepts strings (legacy, default `ghost`) or objects:

```json
"petalRoots": [
  "/path/to/documents",
  { "root": "D:/", "departed": "ghost" },
  { "root": "/path/to/scratch", "departed": "delete" }
]
```

- `ghost` — source-deleted files become tombstones (knowledge kept; purge is manual).
- `delete` — hard delete as today (still overridden by offline: unreachable roots *always* ghost).

`gnote ghosts` lists tombstones; `gnote ghosts --purge` removes `departed: deleted` ghosts.

## Volume-aware origins

Drive letters lie — USB sticks remount at `E:`, `F:`. `origin_display` is what the human sees ("Last seen on D:\research"); `origin_uri` is the matching identity: `drive://<volume-label>/<relpath>` where the volume label is stable across letters. Reconnect matching compares `origin_uri`, not display.

## Foreign-vault passports

Federation without live mounts:

- `gnote passport export` → `.gnote/passport.json`: `{id, title, tags, excerpt, hash, origin_uri}` per note.
- `gnote passport import <file>` creates **ghost stubs** under `ghost/<vault-slug>/<id>.md` — excerpt-only bodies, ghost frontmatter, `ghost_of: <source-vault-id>`. Searchable knowledge of notes never held locally.
- When the real vault appears (scanned as a root or dropped into `.petal`), stubs promote to full materialized notes — same id/dest reconciliation the scanner already does, keeping `petal_repo`/`petal_source` provenance.

## UI

- **Banner** on ghost notes in reading + editor views: `◌ Ghost — last seen on D:\research\note.md · Oct 26`.
- **Ghost wikilinks**: targets with `ghost: true` render as dashed/spooky links (distinct from red links — the knowledge exists, it's just away).
- `status:ghost` / `departed:offline` work in `query` blocks out of the box — ghost notes remain fully searchable and tagged.

## Edge cases

- **Edited ghost, source returns** — if the ghost body diverged from the last snapshot, source wins, but the edited body is stashed under `conflicts/<dest>` (never silently lose handwriting).
- **Id collisions** — ghost stubs reuse `claimDest`/namespacing: foreign `id` colliding with a live vault id lands as `<vault>-<id>` with `ghost_of` recording the original.
- **Privacy** — `origin_display` embeds absolute paths (usernames, drive letters). `passport export` writes `origin_uri` but **not** `origin_display` by default; `--include-paths` opts in.
- **Scope** — only scanner-owned dests ghost (manifest-tracked). Hand-authored notes under `petal/` are never tombstoned by a sweep.

## Phases

1. **Lifecycle** — ghost demotion/promotion in `sweep()`, `departed` detection (stat root first), manifest retention, `petalRoots` object form.
2. **Surface** — `gnote ghosts` list/purge, ghost banner + link styling in the web UI.
3. **Federation** — `passport export|import`, `ghost/<vault>/` stubs, promotion on live contact.
4. **Origins** — `drive://` volume-label URIs.

## Related

[[PetalScanner]] mechanics (provenance fields, manifest) · [[Research Addendum]] · [[Zettelkasten Method]] (a ghost is a note that went away, not a link that died)
