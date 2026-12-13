---
id: gof-interpreter
title: Interpreter
tags: [pattern, behavioral, gof]
---

**Intent:** Given a language, define a representation for its grammar along with an interpreter that uses the representation to interpret sentences.

**Use when** there is a language to interpret and statements can be represented as syntax trees — simple DSLs, regex-like grammars, rule engines.

**Trade-offs:** Easy to change/extend the grammar with classes; complex grammars are hard to maintain and better served by parser generators.

**Related:** [[Composite]] (the syntax tree), [[Flyweight]] (shared terminals), [[Iterator]], [[Visitor]] (interpret behavior)

_Catalog: [[GoF Design Patterns]]_
