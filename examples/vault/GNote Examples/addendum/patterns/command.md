---
id: gof-command
title: Command
tags: [pattern, behavioral, gof]
---

**Intent:** Encapsulate a request as an object, letting you parameterize clients with different requests, queue or log requests, and support undoable operations.

**Use when** you need to parameterize objects with an action to perform, queue/schedule/execute requests at different times, or support undo/redo — menus, macros, job queues.

**Trade-offs:** Decouples invoker from receiver and turns requests into first-class objects; adds a class per command unless generalized.

**Related:** [[Composite]] (macro-commands), [[Memento]] (undo state), [[Prototype]] (copying commands)

_Catalog: [[GoF Design Patterns]]_
