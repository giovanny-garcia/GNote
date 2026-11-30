import { describe, expect, it } from "vitest";
import { MemoryStorage, Vault } from "@gnote/core";
import { LinkGraph } from "@gnote/graph";
import { SearchEngine } from "@gnote/search";
import { VariableEngine } from "@gnote/variables";
import { WikiRenderer, type RenderedPage } from "@gnote/render";

async function setup() {
  const vault = await Vault.open(
    new MemoryStorage({
      "pump.md": [
        "---", "id: pump", "title: Pump P-101", "aliases: [Main Pump]", "tags: [equipment, component]", "flow_rate: 120", "power: \"= flow_rate / 10\"", "feeds: \"[[Tank]]\"", "_internal: hidden", "---",
        "# Pump P-101", "", "Feeds [[Tank|the tank]] and [[Nonexistent]]. Power {{power}} kW. Bad {{1 / 0}}.", "", "## Specs", "Flow {{flow_rate}}.", "", "## Specs", "Duplicate heading.", "", "![[Tank#Capacity]]", "", "```js", "const x = '[[NotALink]]';", "```",
      ].join("\n"),
      "tank.md": "---\nid: tank\ntitle: Tank\ntags: [component]\nflow_rate: 0\n---\nIntro.\n\n## Capacity\nHolds 5 m³. Back to [[Pump P-101]].\n\n![[Tank]]",
      "list.md": "---\nid: list\ntitle: Components\n---\n```query\ntag:component\ncolumns: flow_rate, power\nsort: flow_rate desc\n```\n\n```dataset csv\nname,ref\nA,[[Tank]]\n```",
      "self.md": "---\nid: self\ntitle: Self\n---\n![[Self]]\n\n<script>alert(1)</script>",
    }),
  );
  const graph = new LinkGraph(vault);
  const search = new SearchEngine(vault, graph);
  const variables = new VariableEngine({ notes: () => vault.notes(), get: (i) => vault.get(i), resolve: (t) => vault.resolve(t), query: (q) => search.select(q) });
  return new WikiRenderer({ vault, graph, variables, query: (q) => search.select(q) });
}

describe("WikiRenderer", () => {
  it("renders links, red links, variables and errors", async () => {
    const page = (await setup()).render("pump") as RenderedPage;
    expect(page.html).toContain('<a class="wikilink" href="/note/tank" data-note-id="tank" title="Tank">the tank</a>');
    expect(page.html).toContain('class="wikilink new" href="/new?title=Nonexistent"');
    expect(page.html).toContain("Power 12 kW");
    expect(page.html).toMatch(/<span class="var-error"[^>]*>#DIV\/0/);
    expect(page.html).toContain("[[NotALink]]");
    expect(page.redLinks).toEqual(["Nonexistent"]);
    expect(page.html).not.toMatch(/<h1/);
  });

  it("builds TOC with unique anchors matching the HTML", async () => {
    const page = (await setup()).render("pump") as RenderedPage;
    expect(page.toc.map((t) => t.slug)).toEqual(["specs", "specs-1"]);
    expect(page.html).toContain('<h2 id="specs">');
    expect(page.html).toContain('<h2 id="specs-1">');
  });

  it("builds an infobox from fields, with computed values and typed links", async () => {
    const page = (await setup()).render("pump") as RenderedPage;
    expect(page.infobox.map((r) => r.key)).toEqual(["flow_rate", "power", "feeds"]);
    expect(page.infobox.find((r) => r.key === "power")).toMatchObject({ html: "12", computed: true });
    expect(page.infobox.find((r) => r.key === "feeds")!.html).toContain('href="/note/tank"');
    expect(page.categories).toEqual(["component", "equipment"]);
  });

  it("transcludes sections and stops on cycles", async () => {
    const r = await setup();
    const pump = r.render("pump") as RenderedPage;
    expect(pump.html).toContain('class="transclusion"');
    expect(pump.html).toContain("Holds 5 m³");
    expect((r.render("self") as RenderedPage).html).toContain("embedding stopped: circular");
    expect((r.render("tank") as RenderedPage).html).toContain("embedding stopped: circular");
  });

  it("follows alias redirects and lists backlinks", async () => {
    const r = await setup();
    const tank = r.render("tank") as RenderedPage;
    expect(tank.backlinks).toEqual([{ id: "pump", title: "Pump P-101", kinds: ["body", "feeds"], embed: true }]);
    expect((r.render("main pump") as RenderedPage).redirectedFrom).toBe("main pump");
  });

  it("renders query and dataset blocks", async () => {
    const html = ((await setup()).render("list") as RenderedPage).html;
    expect(html).toContain('<table class="query-table">');
    expect(html.indexOf("Pump P-101")).toBeLessThan(html.indexOf(">Tank<"));
    expect(html).toContain("<td>12</td>");
    expect(html).toContain('<table class="dataset-table">');
    expect(html).toMatch(/dataset-table[\s\S]*href="\/note\/tank"/);
  });

  it("escapes raw HTML", async () => {
    const html = ((await setup()).render("self") as RenderedPage).html;
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("returns a missing page listing who wants it", async () => {
    expect((await setup()).render("Nonexistent")).toEqual({ exists: false, title: "Nonexistent", wantedBy: [{ id: "pump", title: "Pump P-101" }] });
  });
});

describe("Obsidian-flavoured Markdown", () => {
  async function obsidian(body: string, extra: Record<string, string> = {}) {
    const vault = await Vault.open(new MemoryStorage({ "note.md": body, "other.md": "# Other\n\n## Part\n\n- [ ] inner task", ...extra }));
    const graph = new LinkGraph(vault);
    const files = { resolve: (t: string) => (["pics/diagram.png", "docs/spec.pdf"].find((f) => f.endsWith(t)) ?? undefined) };
    return new WikiRenderer({ vault, graph, files }).render("note") as RenderedPage;
  }

  it("renders callouts, foldable callouts and highlights", async () => {
    const { html } = await obsidian("> [!warning] Careful\n> Hot ==surface==.\n\n> [!tip]-\n> Hidden");
    expect(html).toContain('<div class="callout" data-callout="warning"><div class="callout-title">');
    expect(html).toContain('<span class="callout-title-inner">Careful</span>');
    expect(html).toContain("Hot <mark>surface</mark>.");
    expect(html).toContain('<details class="callout" data-callout="tip"><summary class="callout-title">');
    expect(html).toContain("<span class=\"callout-title-inner\">Tip</span>");
    expect(html).not.toContain("[!warning]");
  });

  it("renders task checkboxes pointing at their source line", async () => {
    const { html } = await obsidian("# Note\n\nIntro\n\n- [ ] open\n- [x] done\n\n![[Other#Part]]");
    expect(html).toContain('<input type="checkbox" class="task-checkbox" data-line="4" data-note-id="note">');
    expect(html).toContain('data-line="5" data-note-id="note" checked>');
    expect(html).toContain('data-line="4" data-note-id="other">');
  });

  it("renders inline tags, strips comments and supports footnotes", async () => {
    const { html } = await obsidian("A #project/alpha note, not #123 or a#b. %%secret%%\n\n%%\nblock\n%%\n\nRef[^1].\n\n[^1]: Footnote.");
    expect(html).toContain('<a class="tag" href="/search?q=tag%3Aproject%2Falpha" data-tag="project/alpha">#project/alpha</a>');
    expect(html).toContain("#123");
    expect(html).toContain("a#b");
    expect(html).not.toContain("secret");
    expect(html).not.toContain("block");
    expect(html).toContain('class="footnotes"');
  });

  it("embeds attachments instead of red-linking them", async () => {
    const page = await obsidian("![[diagram.png|300]]\n\nSee [[spec.pdf]] and ![[spec.pdf]] and ![](diagram.png)");
    expect(page.html).toContain('<img class="embed-image" src="/api/files/pics/diagram.png" alt="diagram.png" width="300" loading="lazy">');
    expect(page.html).toContain('<a class="wikilink file" href="/api/files/docs/spec.pdf"');
    expect(page.html).toContain('<iframe class="embed-pdf" src="/api/files/docs/spec.pdf"');
    expect(page.html).toContain('<img src="/api/files/pics/diagram.png" alt="">');
    expect(page.redLinks).toEqual([]);
  });
});
