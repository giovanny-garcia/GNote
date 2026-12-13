---
id: gof-template-method
title: Template Method
tags: [pattern, behavioral, gof]
---

**Intent:** Define the skeleton of an algorithm in an operation, deferring some steps to subclasses so they can redefine steps without changing the algorithm's structure.

**Use when** the invariant parts of an algorithm should be implemented once with variable parts left to subclasses — framework hooks, IoC ('the Hollywood principle: don't call us, we'll call you').

**Trade-offs:** Fundamental technique for code reuse through inversion of control; subclass-based variation is rigid compared to delegation ([[Strategy]]).

**Related:** [[Factory Method]] (often a template step), [[Strategy]] (composition alternative)

_Catalog: [[GoF Design Patterns]]_
