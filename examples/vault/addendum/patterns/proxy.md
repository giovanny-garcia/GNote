---
id: gof-proxy
title: Proxy
tags: [pattern, structural, gof]
---

**Intent:** Provide a surrogate or placeholder for another object to control access to it.

**Use when** you need a more versatile reference than a simple pointer — remote proxies (RPC stubs), virtual proxies (lazy loading of expensive objects), protection proxies (access rights), smart references.

**Trade-offs:** Introduces a level of indirection for housekeeping like lazy init, caching, and access control; the indirection can hide cost from naive clients.

**Related:** [[Adapter]] (proxy provides the same interface, adapter a different one), [[Decorator]] (similar structure, different intent)

_Catalog: [[GoF Design Patterns]]_
