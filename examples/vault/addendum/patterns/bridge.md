---
id: gof-bridge
title: Bridge
tags: [pattern, structural, gof]
---

**Intent:** Decouple an abstraction from its implementation so the two can vary independently.

**Use when** you want to avoid a permanent binding between abstraction and implementation — e.g. windowing APIs across platforms, or when both abstractions and implementations are subclassed independently (avoids cartesian class explosion).

**Trade-offs:** Implementation is completely decoupled and can switch at run-time; cost is extra indirection and upfront design effort.

**Related:** [[Adapter]] (bridge is designed in, adapter is grafted on), [[Abstract Factory]] (can create/configure bridges)

_Catalog: [[GoF Design Patterns]]_
