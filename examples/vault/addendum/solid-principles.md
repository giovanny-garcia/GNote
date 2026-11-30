---
id: solid-principles
title: SOLID Principles
tags: [research, principles, book]
---

The five class-level design principles underlying [[Clean Architecture]]. Their goal: software structures that tolerate change, are easy to understand, and form the basis of reusable components.

| Principle | Statement | What it buys |
|---|---|---|
| **S**ingle Responsibility | A module should have one, and only one, *reason to change* — i.e. be responsible to one actor. | Changes for one stakeholder can't break another's. |
| **O**pen-Closed | Software entities should be open for extension, closed for modification. | New behavior via new code, not edited old code. |
| **L**iskov Substitution | Subtypes must be substitutable for their base types. | Inheritance hierarchies that don't surprise callers. |
| **I**nterface Segregation | Clients should not be forced to depend on methods they don't use. | Narrow interfaces; changes don't recompile the world. |
| **D**ependency Inversion | High-level policy shouldn't depend on low-level details; both depend on abstractions. | The engine of the Dependency Rule — the only safe way to point control flow and source dependency in opposite directions. |

## Notes

- **SRP** is about *actors*, not just cohesion — the classic violation is one function serving two departments' different needs.
- **OCP** is achieved by partitioning into components and arranging them in a dependency hierarchy that protects higher-level components — same move as Clean Architecture's boundaries.
- **LSP** violations (the square/rectangle problem) are really violations of substitutability contracts, not of "is-a" intuition.
- **DIP** favors *stable* abstractions — interfaces owned by the high-level policy, not by the implementation.
- A related system-level rule: **components should point dependencies in the direction of stability** — see [[Clean Architecture]].

## Related

[[Clean Architecture]] · [[GoF Design Patterns]] · [[Addendum Index]]
