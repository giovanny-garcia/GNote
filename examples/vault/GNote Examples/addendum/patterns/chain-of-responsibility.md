---
id: gof-chain-of-responsibility
title: Chain of Responsibility
tags: [pattern, behavioral, gof]
---

**Intent:** Avoid coupling the sender of a request to its receiver by giving more than one object a chance to handle it; pass the request along a chain.

**Use when** more than one object may handle a request and the handler isn't known in advance — event-bubbling systems, help systems, middleware stacks.

**Trade-offs:** Reduces coupling and lets the set of handlers vary dynamically; receipt isn't guaranteed — the request may fall off the chain.

**Related:** [[Composite]] (chains often traverse a composite), [[Command]], [[Observer]]

_Catalog: [[GoF Design Patterns]]_
