---
id: gof-iterator
title: Iterator
tags: [pattern, behavioral, gof]
---

**Intent:** Provide a way to access the elements of an aggregate object sequentially without exposing its underlying representation.

**Use when** you need multiple traversal strategies over a collection, a uniform traversal interface across different structures, or safe concurrent traversals.

**Trade-offs:** Supports variations in traversal and simplifies the aggregate interface; extremely common — mostly built into modern languages (for...of).

**Related:** [[Composite]] (iterating trees), [[Factory Method]] (polymorphic iterators), [[Memento]] (capturing iteration state)

_Catalog: [[GoF Design Patterns]]_
