import { describe, expect, it } from "vitest";
import { MemoryStorage, Vault } from "@gnote/core";
import { LinkGraph } from "@gnote/graph";

async function setup() {
  const vault = await Vault.open(
    new MemoryStorage({
      "a.md": "---\nid: a\ntitle: A\ndepends_on: \"[[B]]\"\n---\nLinks [[B]], [[C]], [[Missing]] and [[#Intro]].",
      "b.md": "---\nid: b\ntitle: B\n---\nLinks [[C]] and [[Missing]] and [[Other Missing]].",
      "c.md": "---\nid: c\ntitle: C\n---\nLeaf.",
      "d.md": "---\nid: d\ntitle: D\n---\nAlone.",
    }),
  );
  return { vault, graph: new LinkGraph(vault) };
}

describe("LinkGraph", () => {
  it("computes backlinks and referrers", async () => {
    const { graph } = await setup();
    expect(graph.referrers("c").sort()).toEqual(["a", "b"]);
    expect(graph.backlinks("b").map((e) => e.kind).sort()).toEqual(["body", "depends_on"]);
    expect(graph.backlinks("a")).toEqual([]);
  });

  it("reports red links, most wanted first", async () => {
    const { graph } = await setup();
    expect(graph.redLinks()).toEqual([
      { target: "Missing", from: ["a", "b"] },
      { target: "Other Missing", from: ["b"] },
    ]);
  });

  it("groups typed relations", async () => {
    const { graph } = await setup();
    expect(Object.keys(graph.relations("a").outgoing)).toEqual(["depends_on"]);
    expect(graph.relations("b").incoming.depends_on[0].from).toBe("a");
  });

  it("finds orphans, neighbourhoods and paths", async () => {
    const { graph } = await setup();
    expect(graph.orphans()).toEqual(["d"]);
    const sub = graph.neighborhood("c", 1);
    expect(sub.nodes.map((n) => n.id).sort()).toEqual(["a", "b", "c"]);
    const withMissing = graph.neighborhood("b", 1, { includeMissing: true });
    expect(withMissing.nodes.some((n) => n.missing && n.title === "Missing")).toBe(true);
    expect(graph.path("a", "c")).toEqual(["a", "c"]);
    expect(graph.path("a", "d")).toBeUndefined();
  });

  it("exports DOT and Mermaid", async () => {
    const { graph } = await setup();
    expect(graph.toDot()).toContain('"a" -> "b" [label="depends_on"]');
    expect(graph.toMermaid()).toMatch(/^graph LR/);
  });
});
