---
id: gof-abstract-factory
title: Abstract Factory
tags: [pattern, creational, gof]
---

**Intent:** Provide an interface for creating families of related or dependent objects without specifying their concrete classes.

**Use when** a system should be independent of how its products are created, composed, and represented — e.g. toolkits that must work across multiple look-and-feel standards, or platform-specific resource families.

**Trade-offs:** Isolates concrete classes and makes swapping product families easy, but adding a new product kind forces changes to the factory interface and every subclass.

**Related:** [[Factory Method]] (factories are often implemented with it), [[Prototype]], [[Singleton]]

_Catalog: [[GoF Design Patterns]]_
