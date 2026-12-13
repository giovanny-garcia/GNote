---
id: gof-facade
title: Facade
tags: [pattern, structural, gof]
---

**Intent:** Provide a unified, higher-level interface to a set of interfaces in a subsystem, making the subsystem easier to use.

**Use when** you want a simple entry point to a complex subsystem — compilers, parsers, complex engines — or to layer systems and reduce coupling between them.

**Trade-offs:** Shields clients from subsystem complexity and reduces coupling, but a facade can become a god-object for everything the subsystem does.

**Related:** [[Abstract Factory]] (facades can vend objects), [[Mediator]] (facade abstracts functionality, mediator abstracts cooperation)

_Catalog: [[GoF Design Patterns]]_
