---
id: gof-builder
title: Builder
tags: [pattern, creational, gof]
---

**Intent:** Separate the construction of a complex object from its representation so the same construction process can create different representations.

**Use when** the construction algorithm should be independent of the parts, or an object needs step-by-step construction with many optional parameters (Telescoping-constructor antidote).

**Trade-offs:** Finer control over construction and can vary internal representation; the cost is a separate Builder class per product type.

**Related:** [[Abstract Factory]] (builders construct stepwise, factories in one shot), [[Composite]] (what builders often build)

_Catalog: [[GoF Design Patterns]]_
