---
id: gof-prototype
title: Prototype
tags: [pattern, creational, gof]
---

**Intent:** Specify the kinds of objects to create using a prototypical instance, and create new objects by copying this prototype.

**Use when** classes to instantiate are specified at run-time, or building objects is expensive relative to cloning (deep hierarchies, config-derived objects).

**Trade-offs:** Adds/removes products at run-time and reduces subclassing, but every prototype must implement clone — deep vs. shallow copy semantics bite.

**Related:** [[Abstract Factory]], [[Composite]], [[Decorator]] (both often clone-heavy)

_Catalog: [[GoF Design Patterns]]_
