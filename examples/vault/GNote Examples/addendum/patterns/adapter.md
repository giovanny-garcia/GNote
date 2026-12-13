---
id: gof-adapter
title: Adapter
tags: [pattern, structural, gof]
---

**Intent:** Convert the interface of a class into another interface clients expect, so classes with incompatible interfaces can work together.

**Use when** integrating a third-party library or legacy class whose interface doesn't match what the rest of the system expects — also called a wrapper.

**Trade-offs:** Reuses existing code without modification; adds a small indirection layer, and two-way adapters get complicated.

**Related:** [[Bridge]] (designed up-front vs. adapter applied after the fact), [[Proxy]], [[Decorator]] (all wrap an object differently)

_Catalog: [[GoF Design Patterns]]_
