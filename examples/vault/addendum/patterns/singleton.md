---
id: gof-singleton
title: Singleton
tags: [pattern, creational, gof]
---

**Intent:** Ensure a class has only one instance and provide a global point of access to it.

**Use when** exactly one instance is needed and must be accessible from a well-known point — registries, connection pools, configuration objects.

**Trade-offs:** Controlled access and lazy creation, but it's global state in disguise: hard to test, hard to subclass, lifetime problems in hierarchies. Prefer dependency injection where possible.

**Related:** [[Abstract Factory]], [[Builder]], [[Prototype]] (often implemented as singletons)

_Catalog: [[GoF Design Patterns]]_
