---
id: gof-strategy
title: Strategy
tags: [pattern, behavioral, gof]
---

**Intent:** Define a family of algorithms, encapsulate each one, and make them interchangeable so the algorithm varies independently from the clients that use it.

**Use when** many related classes differ only in behavior, or you need variants of an algorithm — sorting, layout, pricing, validation rules.

**Trade-offs:** Alternatives to subclassing and eliminates conditionals; clients must know the strategies exist, adding objects to the design.

**Related:** [[Flyweight]] (strategies are shareable), [[Template Method]] (strategy varies by delegation, template by inheritance), [[Decorator]]

_Catalog: [[GoF Design Patterns]]_
