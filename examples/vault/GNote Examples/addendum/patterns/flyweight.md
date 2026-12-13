---
id: gof-flyweight
title: Flyweight
tags: [pattern, structural, gof]
---

**Intent:** Use sharing to support large numbers of fine-grained objects efficiently.

**Use when** an application uses a huge number of similar objects whose storage costs are high and most state can be made extrinsic — characters in a document, particles, sprites.

**Trade-offs:** Huge memory savings at scale; cost is the run-time hit of computing/looking up extrinsic state and non-trivial code complexity.

**Related:** [[Composite]], [[State]], [[Strategy]] (all shareable as flyweights), [[Singleton]] (the factory often is one)

_Catalog: [[GoF Design Patterns]]_
