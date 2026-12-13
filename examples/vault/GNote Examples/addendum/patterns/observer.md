---
id: gof-observer
title: Observer
tags: [pattern, behavioral, gof]
---

**Intent:** Define a one-to-many dependency between objects so that when one object changes state, all its dependents are notified and updated automatically.

**Use when** an abstraction has two aspects, one dependent on the other — model-view separation, event systems, reactive updates; also called publish-subscribe.

**Trade-offs:** Decouples subject from observers and supports broadcast communication; unexpected cascades of updates are the classic hazard.

**Related:** [[Mediator]] (observer mediates simple coupling), [[Singleton]] (ChangeManager in the book)

_Catalog: [[GoF Design Patterns]]_
