---
id: gof-memento
title: Memento
tags: [pattern, behavioral, gof]
---

**Intent:** Without violating encapsulation, capture and externalize an object's internal state so the object can be restored later.

**Use when** snapshots/undo are needed and directly exposing state would break encapsulation — editor undo stacks, game save states, transaction rollbacks.

**Trade-offs:** Preserves encapsulation boundaries; can be expensive if mementos hold lots of state or caretaker copies them blindly.

**Related:** [[Command]] (commands can use mementos for undo), [[Iterator]]

_Catalog: [[GoF Design Patterns]]_
