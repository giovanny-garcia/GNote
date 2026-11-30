---
id: clean-architecture
title: Clean Architecture
tags: [research, architecture, book]
source: "Clean Architecture — Robert C. Martin (2017)"
---

**Core thesis:** the architecture of a system is defined by **boundaries** drawn between components — boundaries that keep business rules independent of frameworks, databases, UIs, and every other **detail**. Details are plugins; they should plug into the business rules, never the reverse.

## The Dependency Rule

Source-code dependencies may only point **inward**, toward higher-level policy. Nothing in an inner circle can know anything about an outer circle — not names, not functions, not formats.

```
[ Entities ] ← [ Use Cases ] ← [ Interface Adapters ] ← [ Frameworks & Drivers ]
   (highest policy)                                        (lowest details)
```

## The four layers

- **Entities** — enterprise-wide business rules; plain data + the most general rules. Change least.
- **Use Cases** — application-specific business rules; orchestrate entities per user action ("interactors").
- **Interface Adapters** — presenters, controllers, gateways; convert data between use-case format and delivery/persistence formats.
- **Frameworks & Drivers** — the web framework, DB, devices, UI — volatile tools kept at the rim.

Crossing a boundary inward→outward is only legal via **dependency inversion**: the use case defines an *output port* interface, the adapter *implements* it.

## SOLID foundations

The book builds the layers on the [[SOLID Principles]] — the Dependency Inversion Principle is what makes the Dependency Rule enforceable at run-time.

## Practical consequences

- **Screaming architecture** — the architecture should scream its *intent* ("health-care system") not its *framework* ("a Rails app"). Use cases are first-class elements, not hidden inside framework directories.
- **Database is a detail** — SQL is a vendor artifact; persistence lives behind a gateway interface on the adapters ring.
- **Frameworks are tools, not ways of life** — don't marry them; keep them behind the boundary.
- **Humble Object** — split hard-to-test surface (views, listeners) into a testable core + a humble shell with no logic.
- **Testability is a consequence** — if business rules need the framework up to be tested, the boundary is in the wrong place.

## Related

[[SOLID Principles]] · [[GoF Design Patterns]] (Adapter, Facade, and Proxy are the everyday mechanics of boundaries) · [[Addendum Index]]
