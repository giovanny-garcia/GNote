---
id: cooling-loop
title: Cooling Loop
tags: [system]
components: "= notes('links-to:\"Cooling Loop\" tag:component')"
component_count: "= count(components)"
total_cost: "= sum(components.cost)"
installed_kw: "= sum(components.rated_kw)"
---

The chilled-water loop is made up of {{component_count}} components: {{join(components.title)}}.

## Budget

The total equipment cost is **{{total_cost}}**. This figure is calculated from the `cost` field of each component note.

```query
links-to:"Cooling Loop" tag:component
columns: cost, status
sort: cost desc
```

## Flow

[[Pump P-101]] → [[Heat Exchanger E-201]] → [[Chiller CH-1]] → back to the pump.
