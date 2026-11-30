---
id: help
title: Help
tags: [meta]
---

# Help

## Essential shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl O` | Quick switcher: find or create a note |
| `Ctrl P` | Command palette |
| `Alt N` | New note |
| `Alt D` | Open today's daily note |
| `Ctrl E` | Toggle editing/reading view |
| `Ctrl G` | Open the global graph |
| `Ctrl Shift F` | Search the vault |
| `Alt T` / `Alt W` | New tab / close tab |

## Markdown additions

- `[[Note]]` creates an internal link. Unresolved links stay visible so they can be created later.
- `![[Note]]` embeds another note or a section of it.
- Frontmatter fields become properties. A field whose value starts with `=` is computed.
- `{{field}}` inserts a property value in the rendered note.
- ```` ```query ```` blocks render live tables of matching notes.

## Vault safety

Notes remain ordinary Markdown files in the vault folder. GNote keeps its indexes in memory and rebuilds them from those files, so the vault can also be edited with any text editor.
