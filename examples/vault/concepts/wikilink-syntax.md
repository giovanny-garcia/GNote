---
id: wikilink-syntax
title: Wikilink Syntax
tags: [concept, meta]
---

| You write | Meaning |
|---|---|
| `[[Note]]` | link by title, alias, id or file name |
| `[[Note\|label]]` | link with custom text |
| `[[Note#Section]]` | link to a heading |
| `![[Note]]` / `![[Note#Section]]` | transclude (embed) a note or section |
| `field: "[[Note]]"` in frontmatter | typed relation (shows under its field name in "What links here") |
| `{{field}}`, `{{[[Note]].field}}` | variable interpolation |
| `field: "= expression"` | computed field |
