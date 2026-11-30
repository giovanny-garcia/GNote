---
id: gof-mediator
title: Mediator
tags: [pattern, behavioral, gof]
---

**Intent:** Define an object that encapsulates how a set of objects interact, promoting loose coupling by keeping objects from referring to each other explicitly.

**Use when** a set of objects communicate in well-defined but complex ways — dialog boxes where widgets trigger each other, air-traffic control for components.

**Trade-offs:** Centralizes control and decouples colleagues; the mediator itself can become monolithic and hard to reason about.

**Related:** [[Facade]] (mediator abstracts cooperation, facade abstracts functionality), [[Observer]] (how colleagues get notified)

_Catalog: [[GoF Design Patterns]]_
