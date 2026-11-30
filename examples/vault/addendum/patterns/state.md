---
id: gof-state
title: State
tags: [pattern, behavioral, gof]
---

**Intent:** Allow an object to alter its behavior when its internal state changes; the object will appear to change its class.

**Use when** an object's behavior depends on its state and must change at run-time — TCP connections, document modes, any large multi-branch conditional keyed on state.

**Trade-offs:** Localizes state-specific behavior and makes transitions explicit; introduces many small state classes.

**Related:** [[Flyweight]] (state objects are shareable), [[Singleton]] (states usually are), [[Strategy]] (similar structure, different intent)

_Catalog: [[GoF Design Patterns]]_
