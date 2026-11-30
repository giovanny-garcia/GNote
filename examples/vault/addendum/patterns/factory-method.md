---
id: gof-factory-method
title: Factory Method
tags: [pattern, creational, gof]
---

**Intent:** Define an interface for creating an object, but let subclasses decide which class to instantiate.

**Use when** a class can't anticipate the class of objects it must create, or you want to localize the knowledge of which subclass gets created (framework hooks).

**Trade-offs:** Eliminates binding to concrete classes and gives subclasses a hook, but every new product may need a matching Creator subclass — proliferation risk.

**Related:** [[Abstract Factory]], [[Template Method]] (a factory method is often a template step), [[Prototype]]

_Catalog: [[GoF Design Patterns]]_
