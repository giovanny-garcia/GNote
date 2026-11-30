import { describe, expect, it } from "vitest";
import { MemoryStorage, Vault } from "@gnote/core";
import { LinkGraph } from "@gnote/graph";
import { SearchEngine } from "@gnote/search";
import { VariableEngine, parse } from "@gnote/variables";

async function setup(extra: Record<string, string> = {}) {
  const vault = await Vault.open(
    new MemoryStorage({
      "pump.md": "---\nid: pump\ntitle: Pump P-101\ntags: [component]\nflow_rate: 120\nhead_m: 30\nefficiency: 0.8\npower_kw: \"= round(flow_rate / 3600 * 1000 * 9.81 * head_m / efficiency / 1000, 2)\"\ncost: 1500\n---\nPump delivers {{flow_rate}} m³/h needing {{power_kw}} kW. Escaped: \\{{flow_rate}}. Code: `{{flow_rate}}`.",
      "motor.md": "---\nid: motor\ntitle: Motor M-7\ntags: [component]\nrated_kw: 15\ndrives: \"[[Pump P-101]]\"\nmargin: \"= rated_kw - [[Pump P-101]].power_kw\"\nok: \"= margin > 0 ? 'OK' : 'UNDERSIZED'\"\ncost: 900\n---\nMargin {{round(margin, 1)}} kW → {{ok}}.",
      "system.md": "---\nid: system\ntitle: Cooling System\ntotal_cost: \"= sum(notes('tag:component').cost)\"\nparts: \"= count(notes('tag:component'))\"\n---\nTotal {{total_cost}} for {{parts}} parts: {{join(notes('tag:component').title)}}.",
      ...extra,
    }),
  );
  const graph = new LinkGraph(vault);
  const search = new SearchEngine(vault, graph);
  const vars = new VariableEngine({
    notes: () => vault.notes(),
    get: (id) => vault.get(id),
    resolve: (t) => vault.resolve(t),
    query: (q) => search.select(q),
    referrers: (id) => graph.referrers(id),
  });
  return { vault, graph, search, vars };
}

describe("expression parser", () => {
  it("respects precedence and associativity", () => {
    expect(parse("1 + 2 * 3 ** 2 ** 1")).toMatchObject({ type: "binary", op: "+" });
    expect(() => parse("1 +")).toThrow();
    expect(() => parse("foo(")).toThrow();
  });
});

describe("VariableEngine", () => {
  it("evaluates literals and computed fields", async () => {
    const { vars } = await setup();
    expect(vars.value("pump", "flow_rate").value).toBe(120);
    expect(vars.value("pump", "power_kw").value).toBe(12.26);
    expect(vars.evaluate("pump", "1 + 2 * 3 ** 2").value).toBe(19);
    expect(vars.evaluate("pump", "2 ** 3 ** 2").value).toBe(512);
    expect(vars.evaluate("pump", "'a' + 1").value).toBe("a1");
    expect(vars.evaluate("pump", "missing ?? 'default'").value).toBe("default");
  });

  it("follows cross-note references", async () => {
    const { vars } = await setup();
    expect(vars.value("motor", "margin").value).toBeCloseTo(2.74, 5);
    expect(vars.value("motor", "ok").value).toBe("OK");
    expect(vars.evaluate("motor", "drives.flow_rate").value).toBe(120);
    expect(vars.evaluate("motor", "[[Pump P-101]].title").value).toBe("Pump P-101");
  });

  it("aggregates over queries", async () => {
    const { vars } = await setup();
    expect(vars.value("system", "total_cost").value).toBe(2400);
    expect(vars.value("system", "parts").value).toBe(2);
    expect(vars.evaluate("system", "where(notes('tag:component'), 'cost', 900).title").value).toEqual(["Motor M-7"]);
  });

  it("interpolates outside code and honours escapes", async () => {
    const { vault, vars } = await setup();
    expect(vars.interpolate("pump", vault.get("pump")!.body)).toBe(
      "Pump delivers 120 m³/h needing 12.26 kW. Escaped: {{flow_rate}}. Code: `{{flow_rate}}`.",
    );
    expect(vars.interpolate("system", vault.get("system")!.body)).toBe("Total 2400 for 2 parts: Motor M-7, Pump P-101.");
  });

  it("reports errors and cycles without throwing", async () => {
    const { vars } = await setup({
      "loop.md": "---\nid: loop\na: \"= b + 1\"\nb: \"= a + 1\"\nbad: \"= [[Nope]].x\"\ndiv: \"= 1 / 0\"\nfn: \"= nope()\"\n---\n{{ 1 + }}",
    });
    expect(vars.value("loop", "a").error).toMatch(/#CYCLE/);
    expect(vars.value("loop", "bad").error).toMatch(/#REF/);
    expect(vars.value("loop", "div").error).toMatch(/#DIV\/0/);
    expect(vars.value("loop", "fn").error).toMatch(/#NAME/);
    const errors = vars.check();
    expect(errors.filter((e) => e.id === "loop").length).toBeGreaterThanOrEqual(5);
  });

  it("tracks variable flow upstream and downstream", async () => {
    const { vars } = await setup();
    expect(vars.dependencies("motor")).toEqual([{ from: "pump", to: "motor", fields: ["power_kw"] }]);
    expect(vars.dependents("pump").map((e) => e.to).sort()).toEqual(["motor", "system"]);
    expect(vars.impact("pump").sort()).toEqual(["motor", "system"]);
  });

  it("recomputes after invalidation", async () => {
    const { vault, vars } = await setup();
    await vault.update("pump", { fields: { flow_rate: 240 } });
    vars.invalidate();
    expect(vars.value("pump", "power_kw").value).toBe(24.53);
    expect(vars.value("motor", "ok").value).toBe("UNDERSIZED");
  });
});
