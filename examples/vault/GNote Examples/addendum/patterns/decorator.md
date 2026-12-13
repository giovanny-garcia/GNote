---
id: gof-decorator
title: Decorator
tags: [pattern, structural, gof]
---

**Intent:** Attach additional responsibilities to an object dynamically; a flexible alternative to subclassing for extending functionality.

**Use when** responsibilities can be added/removed at run-time — scrollbars on windows, buffered I/O wrappers — or subclassing would explode into combinations.

**Trade-offs:** More flexible than inheritance and composes at run-time; produces many small look-alike objects that are hard to debug and learn.

**Related:** [[Adapter]] (decorator changes responsibilities, adapter changes interface), [[Composite]], [[Strategy]]

_Catalog: [[GoF Design Patterns]]_
