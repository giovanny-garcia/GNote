---
id: motor-m-7
title: Motor M-7
tags: [component, equipment/electrical]
tag: M-7
status: active
rated_kw: 15
drives: "[[Pump P-101]]"
margin_kw: "= round(rated_kw - drives.shaft_kw, 2)"
sizing: "= margin_kw > 0 ? 'OK' : 'UNDERSIZED'"
cost: 2100
part_of: "[[Cooling Loop]]"
---

Induction motor driving [[Pump P-101]].

Sizing check: rated {{rated_kw}} kW versus a pump demand of {{drives.shaft_kw}} kW, which leaves a **{{margin_kw}} kW** margin. Result: **{{sizing}}**.

Change `flow_m3h` on [[Pump P-101]] and this check updates automatically. Run `gnote vars "Motor M-7"` to see where its values come from.
