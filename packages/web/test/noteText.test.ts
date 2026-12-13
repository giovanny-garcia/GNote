import { describe, expect, it } from "vitest";
import { joinNoteText, splitNoteText, startsWithNoteTitle } from "../src/editor/noteText";

describe("editing note text with read-only properties", () => {
  it("preserves the complete properties block when the body is replaced or deleted", () => {
    const properties = "---\r\nid: sample\r\n# Keep this comment\r\nlabels: [one, two]\r\n---\r\n";
    const { properties: locked, body } = splitNoteText(properties + "\r\nOld text");
    expect(body).toBe("\r\nOld text");
    expect(joinNoteText(locked, "New text")).toBe(properties + "New text");
    expect(joinNoteText(locked, "")).toBe(properties);
  });

  it("starts text on a new line after properties with no trailing newline", () => {
    const raw = "---\r\nid: sample\r\n---";
    const { properties, body } = splitNoteText(raw);
    expect(body).toBe("");
    expect(joinNoteText(properties, body)).toBe(raw);
    expect(joinNoteText(properties, "First line")).toBe(raw + "\r\nFirst line");
  });

  it("keeps Markdown without a leading properties block in the editor", () => {
    for (const raw of ["", "---\nAn opening rule", "Heading\n\n---\n\nText"]) {
      expect(splitNoteText(raw)).toEqual({ properties: "", body: raw });
    }
  });
});

describe("the leading note heading", () => {
  it("matches the note title across common level-one heading styles", () => {
    expect(startsWithNoteTitle("\r\n# Project log ##\r\n\r\nBody", "Project log")).toBe(true);
    expect(startsWithNoteTitle("Project log\n===========\n", "Project log")).toBe(true);
  });

  it("keeps the app title visible for independent, later, or non-heading text", () => {
    for (const body of ["# Weekly plan", "Intro\n\n# Project log", "## Project log", "    # Project log", "Project log"]) {
      expect(startsWithNoteTitle(body, "Project log")).toBe(false);
    }
  });
});
