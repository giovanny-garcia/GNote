---
id: gof-composite
title: Composite
tags: [pattern, structural, gof]
---

**Intent:** Compose objects into tree structures to represent part-whole hierarchies; let clients treat individual objects and compositions uniformly.

**Use when** you have recursive structures — file trees, UI widget trees, org charts — and want clients to ignore the difference between leaf and container.

**Trade-offs:** Makes client code simple and uniform; the trade-off is that overly general designs can make it hard to restrict which components a composite may hold.

**Related:** [[Iterator]] (traverse composites), [[Visitor]] (localize operations over them), [[Decorator]]

_Catalog: [[GoF Design Patterns]]_
