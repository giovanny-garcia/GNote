---
id: importing-datasets
title: Importing Datasets
tags: [concept, howto]
---

```bash
gnote import examples/datasets/instruments.csv --vault examples/vault \
  --title "{{tag}} {{type}}" --key tag --links loop --tags instrument --folder instruments
```

Each row becomes one note. Re-running the import **updates** the notes that match on `--key` instead of creating duplicates. `--links loop` turns the `loop` column into `[[wikilinks]]`, so the imported notes are cross-referenced straight away.

Inline datasets render as tables:

```dataset csv
tag,type,range
FT-101,Flow transmitter,0-200 m3/h
PT-102,Pressure transmitter,0-10 bar
```
