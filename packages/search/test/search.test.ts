import { describe, expect, it } from "vitest";
import { MemoryStorage, Vault } from "@gnote/core";
import { LinkGraph } from "@gnote/graph";
import { SearchEngine, parseQuery } from "@gnote/search";

async function setup() {
  const vault = await Vault.open(
    new MemoryStorage({
      "pump.md": "---\nid: pump\ntitle: Pump P-101\naliases: [Main Pump]\ntags: [equipment/rotating]\nflow_rate: 120\nstatus: active\n---\nCentrifugal pump feeding [[Tank T-1]]. Requires hydraulic oil.",
      "tank.md": "---\nid: tank\ntitle: Tank T-1\ntags: [equipment/static]\ncapacity: 5000\nstatus: active\n---\nStorage tank for process water.",
      "motor.md": "---\nid: motor\ntitle: Motor M-7\ntags: [equipment/rotating, electrical]\nflow_rate: 0\nstatus: retired\n---\nDrives [[Pump P-101]]. See [[Missing Note]].",
      "meeting.md": "---\nid: meeting\ntitle: Weekly meeting\ntags: [log]\n---\nDiscussed the pump vibration issue.",
    }),
  );
  const graph = new LinkGraph(vault);
  return { vault, graph, search: new SearchEngine(vault, graph) };
}

describe("parseQuery", () => {
  it("splits terms, phrases, exclusions and filters", () => {
    expect(parseQuery('pump "hydraulic oil" -vibration tag:equipment links-to:"Tank T-1" flow_rate>=100 -tag:log')).toEqual({
      terms: ["pump"],
      phrases: ["hydraulic oil"],
      excluded: ["vibration"],
      filters: [
        { negate: false, key: "tag", op: ":", value: "equipment" },
        { negate: false, key: "links-to", op: ":", value: "Tank T-1" },
        { negate: false, key: "flow_rate", op: ">=", value: "100" },
        { negate: true, key: "tag", op: ":", value: "log" },
      ],
    });
  });
});

describe("SearchEngine", () => {
  it("ranks title matches first and supports prefix + fuzzy", async () => {
    const { search } = await setup();
    expect(search.search("pump").hits[0].id).toBe("pump");
    expect(search.search("centrif").hits.map((h) => h.id)).toEqual(["pump"]);
    expect(search.search("centrifgal").hits.map((h) => h.id)).toEqual(["pump"]);
    expect(search.search("main pump").hits[0].id).toBe("pump");
  });

  it("applies structured filters", async () => {
    const { search } = await setup();
    const ids = (q: string) => search.search(q).hits.map((h) => h.id).sort();
    expect(ids("tag:equipment")).toEqual(["motor", "pump", "tank"]);
    expect(ids("tag:equipment/rotating -tag:electrical")).toEqual(["pump"]);
    expect(ids('links-to:"Tank T-1"')).toEqual(["pump"]);
    expect(ids("links-to:pump")).toEqual(["motor"]);
    expect(ids("linked-from:motor")).toEqual(["pump"]);
    expect(ids("flow_rate>=100")).toEqual(["pump"]);
    expect(ids("has:capacity")).toEqual(["tank"]);
    expect(ids("status:active")).toEqual(["pump", "tank"]);
    expect(ids("status!=active")).toEqual(["meeting", "motor"]);
    expect(ids("is:broken")).toEqual(["motor"]);
    expect(ids('pump -vibration')).toEqual(["motor", "pump"]);
    expect(ids('"hydraulic oil"')).toEqual(["pump"]);
  });

  it("returns snippets around matches", async () => {
    const { search } = await setup();
    expect(search.search("vibration").hits[0].snippet).toContain("vibration");
  });

  it("suggests titles and aliases for autocompletion", async () => {
    const { search } = await setup();
    expect(search.suggest("ta")[0].title).toBe("Tank T-1");
    expect(search.suggest("main")[0]).toEqual({ id: "pump", title: "Pump P-101", match: "Main Pump" });
  });

  it("updates incrementally", async () => {
    const { vault, search } = await setup();
    const n = await vault.create({ title: "Heat Exchanger", body: "Shell and tube." });
    search.upsert(n);
    expect(search.search("shell").hits[0].id).toBe(n.id);
    search.remove(n.id);
    expect(search.search("shell").total).toBe(0);
  });
});
