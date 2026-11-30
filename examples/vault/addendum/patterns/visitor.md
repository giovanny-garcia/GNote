---
id: gof-visitor
title: Visitor
tags: [pattern, behavioral, gof]
---

**Intent:** Represent an operation to be performed on the elements of an object structure, letting you define a new operation without changing the classes of the elements it operates on.

**Use when** a structure contains many classes and you need operations depending on concrete classes — compilers adding type-checks/optimizations to AST nodes.

**Trade-offs:** Adding operations is easy (new visitor); adding new element classes is hard (every visitor must update). Accumulates state during traversal.

**Related:** [[Composite]] (visitors traverse them), [[Interpreter]], [[Iterator]] (alternate traversal)

_Catalog: [[GoF Design Patterns]]_
