---
id: index
title: Cooling Plant Wiki
aliases: [Home, Main Page]
tags: [meta]
---

# Cooling Plant Wiki

Welcome. This vault documents a small chilled-water [[Cooling Loop]] and shows off [[GNote]]:

- **Cross-references**: links like [[Pump P-101]] resolve by title, alias ([[Main Pump]]) or id. Links to pages that don't exist yet, like [[Chiller CH-1]], show as red links.
- **Variable flow**: [[Pump P-101]] works out its own shaft power, [[Motor M-7]] reads that value to check its margin, and [[Cooling Loop]] adds up costs across every component.
- **Datasets**: `GNote Examples/datasets/GNote Example - Instruments.csv` can be imported as one note per row (see [[Importing Datasets]]).
- **Wiki behaviour**: infoboxes, a table of contents, categories, "What links here" and transclusion (the section below is embedded live from [[Zettelkasten Method]]).
- **Research addendum**: curated topic notes from the software-engineering canon — [[Research Addendum]].

## All components

```query
tag:component
columns: tag, cost, status
sort: cost desc
```

## Method

![[Zettelkasten Method#Principles]]
