---
id: gof-design-patterns
title: GoF Design Patterns
aliases: [Design Patterns, Gang of Four]
tags: [research, patterns, book]
source: "Design Patterns: Elements of Reusable Object-Oriented Software — Gamma, Helm, Johnson, Vlissides (1994)"
---

The 23 classic patterns from the Gang of Four — recurring solutions organized by *purpose* (what the pattern does) and *scope* (class vs. object). See also [[Clean Architecture]] for where pattern-level design meets system-level structure.

## Creational — object creation

| Pattern | One-line summary |
|---|---|
| [[Abstract Factory]] | Families of related products without naming concrete classes |
| [[Builder]] | Same construction process, different representations |
| [[Factory Method]] | Subclasses decide which class to instantiate |
| [[Prototype]] | New objects by copying a prototype |
| [[Singleton]] | One instance, one global access point |

## Structural — composing classes and objects

| Pattern | One-line summary |
|---|---|
| [[Adapter]] | Translate one interface into another |
| [[Bridge]] | Abstraction and implementation vary independently |
| [[Composite]] | Uniform treatment of part-whole trees |
| [[Decorator]] | Add responsibilities dynamically via wrapping |
| [[Facade]] | One high-level interface over a subsystem |
| [[Flyweight]] | Share fine-grained objects for efficiency |
| [[Proxy]] | Surrogate controlling access to another object |

## Behavioral — interaction and responsibility

| Pattern | One-line summary |
|---|---|
| [[Chain of Responsibility]] | Pass a request along a chain of handlers |
| [[Command]] | Requests as first-class objects (queue, log, undo) |
| [[Interpreter]] | Grammar as objects; interpret sentences in a language |
| [[Iterator]] | Sequential access without exposing representation |
| [[Mediator]] | Centralize complex interactions between colleagues |
| [[Memento]] | Snapshot/restore state without breaking encapsulation |
| [[Observer]] | One-to-many change propagation (publish-subscribe) |
| [[State]] | Behavior keyed to internal state — appear to change class |
| [[Strategy]] | Interchangeable algorithm families |
| [[Template Method]] | Skeleton in the base class, steps deferred to subclasses |
| [[Visitor]] | New operations on a structure without editing its classes |

## The two meta-lessons

1. **Program to an interface, not an implementation.** Clients stay unaware of the concrete types they use — what makes [[Abstract Factory]], [[Strategy]], and [[Bridge]] work.
2. **Favor object composition over class inheritance.** Composition ([[Decorator]], [[Strategy]], [[Composite]]) keeps designs flexible at run-time; inheritance fixes them at compile-time — the recurring [[Template Method]] vs [[Strategy]] trade-off.

## Related

[[Clean Architecture]] · [[SOLID Principles]] · [[Addendum Index]]
