---
id: pump-p-101
title: Pump P-101
aliases: [Main Pump, P-101]
tags: [component, equipment/rotating]
tag: P-101
status: active
flow_m3h: 120
head_m: 32
efficiency: 0.78
shaft_kw: "= round(flow_m3h / 3600 * 1000 * 9.81 * head_m / efficiency / 1000, 2)"
cost: 4200
feeds: "[[Heat Exchanger E-201]]"
part_of: "[[Cooling Loop]]"
---

# Pump P-101

Centrifugal pump that circulates chilled water around the [[Cooling Loop]]. It is driven by [[Motor M-7]].

## Duty point

It delivers {{flow_m3h}} m³/h against {{head_m}} m of head. At {{efficiency * 100}} % efficiency that needs **{{shaft_kw}} kW** at the shaft.

## Specs

| Parameter | Value |
|---|---|
| Flow | {{flow_m3h}} m³/h |
| Head | {{head_m}} m |
| Shaft power | {{shaft_kw}} kW |

## Maintenance

Check the seals every quarter. Problems are logged in [[2026-10-01 Vibration on P-101]].
