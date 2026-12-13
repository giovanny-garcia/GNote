# Generates the addendum/ research section for the example vault:
# Clean Architecture (Martin) + Design Patterns (GoF) topic notes.
import pathlib

VAULT = pathlib.Path("examples/vault/GNote Examples/addendum")

PATTERNS = {
    # slug: (title, category, intent, use_when, tradeoffs, related)
    "abstract-factory": ("Abstract Factory", "creational",
        "Provide an interface for creating families of related or dependent objects without specifying their concrete classes.",
        "a system should be independent of how its products are created, composed, and represented — e.g. toolkits that must work across multiple look-and-feel standards, or platform-specific resource families.",
        "Isolates concrete classes and makes swapping product families easy, but adding a new product kind forces changes to the factory interface and every subclass.",
        "[[Factory Method]] (factories are often implemented with it), [[Prototype]], [[Singleton]]"),
    "builder": ("Builder", "creational",
        "Separate the construction of a complex object from its representation so the same construction process can create different representations.",
        "the construction algorithm should be independent of the parts, or an object needs step-by-step construction with many optional parameters (Telescoping-constructor antidote).",
        "Finer control over construction and can vary internal representation; the cost is a separate Builder class per product type.",
        "[[Abstract Factory]] (builders construct stepwise, factories in one shot), [[Composite]] (what builders often build)"),
    "factory-method": ("Factory Method", "creational",
        "Define an interface for creating an object, but let subclasses decide which class to instantiate.",
        "a class can't anticipate the class of objects it must create, or you want to localize the knowledge of which subclass gets created (framework hooks).",
        "Eliminates binding to concrete classes and gives subclasses a hook, but every new product may need a matching Creator subclass — proliferation risk.",
        "[[Abstract Factory]], [[Template Method]] (a factory method is often a template step), [[Prototype]]"),
    "prototype": ("Prototype", "creational",
        "Specify the kinds of objects to create using a prototypical instance, and create new objects by copying this prototype.",
        "classes to instantiate are specified at run-time, or building objects is expensive relative to cloning (deep hierarchies, config-derived objects).",
        "Adds/removes products at run-time and reduces subclassing, but every prototype must implement clone — deep vs. shallow copy semantics bite.",
        "[[Abstract Factory]], [[Composite]], [[Decorator]] (both often clone-heavy)"),
    "singleton": ("Singleton", "creational",
        "Ensure a class has only one instance and provide a global point of access to it.",
        "exactly one instance is needed and must be accessible from a well-known point — registries, connection pools, configuration objects.",
        "Controlled access and lazy creation, but it's global state in disguise: hard to test, hard to subclass, lifetime problems in hierarchies. Prefer dependency injection where possible.",
        "[[Abstract Factory]], [[Builder]], [[Prototype]] (often implemented as singletons)"),
    "adapter": ("Adapter", "structural",
        "Convert the interface of a class into another interface clients expect, so classes with incompatible interfaces can work together.",
        "integrating a third-party library or legacy class whose interface doesn't match what the rest of the system expects — also called a wrapper.",
        "Reuses existing code without modification; adds a small indirection layer, and two-way adapters get complicated.",
        "[[Bridge]] (designed up-front vs. adapter applied after the fact), [[Proxy]], [[Decorator]] (all wrap an object differently)"),
    "bridge": ("Bridge", "structural",
        "Decouple an abstraction from its implementation so the two can vary independently.",
        "you want to avoid a permanent binding between abstraction and implementation — e.g. windowing APIs across platforms, or when both abstractions and implementations are subclassed independently (avoids cartesian class explosion).",
        "Implementation is completely decoupled and can switch at run-time; cost is extra indirection and upfront design effort.",
        "[[Adapter]] (bridge is designed in, adapter is grafted on), [[Abstract Factory]] (can create/configure bridges)"),
    "composite": ("Composite", "structural",
        "Compose objects into tree structures to represent part-whole hierarchies; let clients treat individual objects and compositions uniformly.",
        "you have recursive structures — file trees, UI widget trees, org charts — and want clients to ignore the difference between leaf and container.",
        "Makes client code simple and uniform; the trade-off is that overly general designs can make it hard to restrict which components a composite may hold.",
        "[[Iterator]] (traverse composites), [[Visitor]] (localize operations over them), [[Decorator]]"),
    "decorator": ("Decorator", "structural",
        "Attach additional responsibilities to an object dynamically; a flexible alternative to subclassing for extending functionality.",
        "responsibilities can be added/removed at run-time — scrollbars on windows, buffered I/O wrappers — or subclassing would explode into combinations.",
        "More flexible than inheritance and composes at run-time; produces many small look-alike objects that are hard to debug and learn.",
        "[[Adapter]] (decorator changes responsibilities, adapter changes interface), [[Composite]], [[Strategy]]"),
    "facade": ("Facade", "structural",
        "Provide a unified, higher-level interface to a set of interfaces in a subsystem, making the subsystem easier to use.",
        "you want a simple entry point to a complex subsystem — compilers, parsers, complex engines — or to layer systems and reduce coupling between them.",
        "Shields clients from subsystem complexity and reduces coupling, but a facade can become a god-object for everything the subsystem does.",
        "[[Abstract Factory]] (facades can vend objects), [[Mediator]] (facade abstracts functionality, mediator abstracts cooperation)"),
    "flyweight": ("Flyweight", "structural",
        "Use sharing to support large numbers of fine-grained objects efficiently.",
        "an application uses a huge number of similar objects whose storage costs are high and most state can be made extrinsic — characters in a document, particles, sprites.",
        "Huge memory savings at scale; cost is the run-time hit of computing/looking up extrinsic state and non-trivial code complexity.",
        "[[Composite]], [[State]], [[Strategy]] (all shareable as flyweights), [[Singleton]] (the factory often is one)"),
    "proxy": ("Proxy", "structural",
        "Provide a surrogate or placeholder for another object to control access to it.",
        "you need a more versatile reference than a simple pointer — remote proxies (RPC stubs), virtual proxies (lazy loading of expensive objects), protection proxies (access rights), smart references.",
        "Introduces a level of indirection for housekeeping like lazy init, caching, and access control; the indirection can hide cost from naive clients.",
        "[[Adapter]] (proxy provides the same interface, adapter a different one), [[Decorator]] (similar structure, different intent)"),
    "chain-of-responsibility": ("Chain of Responsibility", "behavioral",
        "Avoid coupling the sender of a request to its receiver by giving more than one object a chance to handle it; pass the request along a chain.",
        "more than one object may handle a request and the handler isn't known in advance — event-bubbling systems, help systems, middleware stacks.",
        "Reduces coupling and lets the set of handlers vary dynamically; receipt isn't guaranteed — the request may fall off the chain.",
        "[[Composite]] (chains often traverse a composite), [[Command]], [[Observer]]"),
    "command": ("Command", "behavioral",
        "Encapsulate a request as an object, letting you parameterize clients with different requests, queue or log requests, and support undoable operations.",
        "you need to parameterize objects with an action to perform, queue/schedule/execute requests at different times, or support undo/redo — menus, macros, job queues.",
        "Decouples invoker from receiver and turns requests into first-class objects; adds a class per command unless generalized.",
        "[[Composite]] (macro-commands), [[Memento]] (undo state), [[Prototype]] (copying commands)"),
    "interpreter": ("Interpreter", "behavioral",
        "Given a language, define a representation for its grammar along with an interpreter that uses the representation to interpret sentences.",
        "there is a language to interpret and statements can be represented as syntax trees — simple DSLs, regex-like grammars, rule engines.",
        "Easy to change/extend the grammar with classes; complex grammars are hard to maintain and better served by parser generators.",
        "[[Composite]] (the syntax tree), [[Flyweight]] (shared terminals), [[Iterator]], [[Visitor]] (interpret behavior)"),
    "iterator": ("Iterator", "behavioral",
        "Provide a way to access the elements of an aggregate object sequentially without exposing its underlying representation.",
        "you need multiple traversal strategies over a collection, a uniform traversal interface across different structures, or safe concurrent traversals.",
        "Supports variations in traversal and simplifies the aggregate interface; extremely common — mostly built into modern languages (for...of).",
        "[[Composite]] (iterating trees), [[Factory Method]] (polymorphic iterators), [[Memento]] (capturing iteration state)"),
    "mediator": ("Mediator", "behavioral",
        "Define an object that encapsulates how a set of objects interact, promoting loose coupling by keeping objects from referring to each other explicitly.",
        "a set of objects communicate in well-defined but complex ways — dialog boxes where widgets trigger each other, air-traffic control for components.",
        "Centralizes control and decouples colleagues; the mediator itself can become monolithic and hard to reason about.",
        "[[Facade]] (mediator abstracts cooperation, facade abstracts functionality), [[Observer]] (how colleagues get notified)"),
    "memento": ("Memento", "behavioral",
        "Without violating encapsulation, capture and externalize an object's internal state so the object can be restored later.",
        "snapshots/undo are needed and directly exposing state would break encapsulation — editor undo stacks, game save states, transaction rollbacks.",
        "Preserves encapsulation boundaries; can be expensive if mementos hold lots of state or caretaker copies them blindly.",
        "[[Command]] (commands can use mementos for undo), [[Iterator]]"),
    "observer": ("Observer", "behavioral",
        "Define a one-to-many dependency between objects so that when one object changes state, all its dependents are notified and updated automatically.",
        "an abstraction has two aspects, one dependent on the other — model-view separation, event systems, reactive updates; also called publish-subscribe.",
        "Decouples subject from observers and supports broadcast communication; unexpected cascades of updates are the classic hazard.",
        "[[Mediator]] (observer mediates simple coupling), [[Singleton]] (ChangeManager in the book)"),
    "state": ("State", "behavioral",
        "Allow an object to alter its behavior when its internal state changes; the object will appear to change its class.",
        "an object's behavior depends on its state and must change at run-time — TCP connections, document modes, any large multi-branch conditional keyed on state.",
        "Localizes state-specific behavior and makes transitions explicit; introduces many small state classes.",
        "[[Flyweight]] (state objects are shareable), [[Singleton]] (states usually are), [[Strategy]] (similar structure, different intent)"),
    "strategy": ("Strategy", "behavioral",
        "Define a family of algorithms, encapsulate each one, and make them interchangeable so the algorithm varies independently from the clients that use it.",
        "many related classes differ only in behavior, or you need variants of an algorithm — sorting, layout, pricing, validation rules.",
        "Alternatives to subclassing and eliminates conditionals; clients must know the strategies exist, adding objects to the design.",
        "[[Flyweight]] (strategies are shareable), [[Template Method]] (strategy varies by delegation, template by inheritance), [[Decorator]]"),
    "template-method": ("Template Method", "behavioral",
        "Define the skeleton of an algorithm in an operation, deferring some steps to subclasses so they can redefine steps without changing the algorithm's structure.",
        "the invariant parts of an algorithm should be implemented once with variable parts left to subclasses — framework hooks, IoC ('the Hollywood principle: don't call us, we'll call you').",
        "Fundamental technique for code reuse through inversion of control; subclass-based variation is rigid compared to delegation ([[Strategy]]).",
        "[[Factory Method]] (often a template step), [[Strategy]] (composition alternative)"),
    "visitor": ("Visitor", "behavioral",
        "Represent an operation to be performed on the elements of an object structure, letting you define a new operation without changing the classes of the elements it operates on.",
        "a structure contains many classes and you need operations depending on concrete classes — compilers adding type-checks/optimizations to AST nodes.",
        "Adding operations is easy (new visitor); adding new element classes is hard (every visitor must update). Accumulates state during traversal.",
        "[[Composite]] (visitors traverse them), [[Interpreter]], [[Iterator]] (alternate traversal)"),
}

def yaml_escape(s):
    return '"' + s.replace('"', '\\"') + '"'

def pattern_md(slug, p):
    title, cat, intent, use_when, tradeoffs, related = p
    return f"""---
id: gof-{slug}
title: {title}
tags: [pattern, {cat}, gof]
---

**Intent:** {intent}

**Use when** {use_when}

**Trade-offs:** {tradeoffs}

**Related:** {related}

_Catalog: [[GoF Design Patterns]]_
"""

out = VAULT / "patterns"
out.mkdir(parents=True, exist_ok=True)
for slug, p in PATTERNS.items():
    (out / f"{slug}.md").write_text(pattern_md(slug, p), encoding="utf-8")
print(f"wrote {len(PATTERNS)} pattern notes")
