import { describe, expect, it } from "vitest";
import { extractSection, normalizeKey, parseNote, serializeNote } from "@gnote/core";

const raw = `---
id: 20240101120000
title: Pump P-101
aliases: [Main Pump, P101]
tags: [equipment, hydraulics]
flow_rate: 120
feeds: "[[Tank T-1]]"
powered_by: [[Motor M-7]]
---

# Pump P-101

Centrifugal pump feeding [[Tank T-1|the main tank]] and see [[Valve V-3#Specs]].

![[Safety Notes]]

\`[[Not A Link]]\` and

\`\`\`
[[Also Not A Link]]
\`\`\`

## Specs #critical
Some specs.

## Maintenance
Monthly.
`;

describe("parseNote", () => {
  const note = parseNote("equipment/pump-p-101.md", raw);

  it("reads identity fields", () => {
    expect(note.id).toBe("20240101120000");
    expect(note.title).toBe("Pump P-101");
    expect(note.aliases).toEqual(["Main Pump", "P101"]);
    expect(note.tags).toEqual(expect.arrayContaining(["equipment", "hydraulics", "critical"]));
  });

  it("extracts body links but ignores code", () => {
    const body = note.links.filter((l) => l.kind === "body");
    expect(body.map((l) => l.target)).toEqual(["Tank T-1", "Valve V-3", "Safety Notes"]);
    expect(body[0].label).toBe("the main tank");
    expect(body[1].section).toBe("Specs");
    expect(body[2].embed).toBe(true);
    expect(body[0].position?.line).toBe(4);
  });

  it("extracts typed relations from frontmatter, quoted or not", () => {
    const typed = note.links.filter((l) => l.kind !== "body");
    expect(typed).toEqual([
      expect.objectContaining({ target: "Tank T-1", kind: "feeds" }),
      expect.objectContaining({ target: "Motor M-7", kind: "powered_by" }),
    ]);
  });

  it("extracts headings and sections", () => {
    expect(note.headings.map((h) => h.slug)).toEqual(["pump-p-101", "specs-critical", "maintenance"]);
    expect(extractSection(note, "Maintenance")).toBe("Monthly.");
  });

  it("falls back to H1 then filename for the title", () => {
    expect(parseNote("a/b.md", "# Hello\ntext").title).toBe("Hello");
    expect(parseNote("a/some-note.md", "text").title).toBe("some-note");
    expect(parseNote("a/some-note.md", "text").id).toBe("some-note");
  });

  it("extracts markdown .md links resolved against the note's folder", () => {
    const n = parseNote(
      "docs/api/fs.md",
      "See [ensureDir](../ensureDir.md), [top](../index.md#top), " +
        "[ext](https://x.test/y.md), [in-code](`c.md`) and `[skip](z.md)` inline.",
    );
    const md = n.links.filter((l) => l.label !== undefined || l.target.includes("/"));
    // ../ensureDir.md → docs/ensureDir.md ; ../index.md#top → docs/index.md
    expect(n.links.map((l) => l.target)).toEqual(["docs/ensureDir.md", "docs/index.md"]);
    expect(n.links[1].section).toBe("top");
    expect(n.links[0].label).toBe("ensureDir");
    expect(md).toHaveLength(2); // external URL + code-masked links skipped
  });

  it("survives malformed frontmatter", () => {
    const n = parseNote("x.md", "---\n: : [\n---\nbody");
    expect(n.title).toBe("x");
  });

  it("round-trips through serializeNote", () => {
    const again = parseNote(note.path, serializeNote(note.fields, note.body));
    expect(again.fields.flow_rate).toBe(120);
    expect(again.body.trim()).toBe(note.body.trim());
  });
});

describe("normalizeKey", () => {
  it("is case/spacing insensitive", () => {
    expect(normalizeKey("Pump_P-101")).toBe(normalizeKey("pump p 101"));
  });
});
