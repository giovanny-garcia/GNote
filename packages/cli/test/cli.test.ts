import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildCli } from "../src/index.js";

let dir: string;
let output: string;

async function run(...args: string[]): Promise<string> {
  output = "";
  const spy = vi.spyOn(process.stdout, "write").mockImplementation((chunk: string | Uint8Array) => {
    output += String(chunk);
    return true;
  });
  try {
    await buildCli().exitOverride().parseAsync(["node", "gnote", "-v", dir, ...args]);
  } finally {
    spy.mockRestore();
  }
  return output;
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "gnote-cli-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("gnote CLI", () => {
  it("creates, lists, links and searches notes", async () => {
    await run("init");
    await run("new", "Pump", "-t", "equipment", "-b", "Feeds [[Tank]].", "-s", "flow=120", "-s", "double== flow * 2");
    await run("new", "Tank", "-b", "Fed by [[Pump]].");
    expect(await run("list")).toMatch(/Pump.*#equipment/);
    expect(await run("links", "Pump")).toContain("What links here:\n  Tank");
    expect(await run("search", "tag:equipment")).toContain("1 result(s)");
    expect(await run("vars", "Pump", "-e", "double + 1")).toBe("241\n");
    expect(await run("check")).toContain("Red links (1):\n  My First Note");
  });

  it("renames with link rewriting", async () => {
    await run("new", "Pump", "-b", "x");
    await run("new", "Tank", "-b", "Fed by [[Pump]].");
    expect(await run("rename", "Pump", "Feed Pump")).toContain("updated 1 referencing note(s)");
    expect(await run("show", "Tank", "--raw")).toContain("[[Feed Pump]]");
  });

  it("quick-captures unorganized notes into the inbox", async () => {
    expect(await run("capture", "remember", "to", "check", "the", "pressure", "valve"))
      .toContain("inbox/remember-to-check-the-pressure-valve.md");
    const tty = Object.getOwnPropertyDescriptor(process.stdin, "isTTY");
    Object.defineProperty(process.stdin, "isTTY", { configurable: true, value: true });
    try {
      // title-only capture creates an empty note; no args and no pipe errors out
      expect(await run("capture", "--title", "Idea dump")).toContain("inbox/idea-dump.md");
      await expect(run("capture")).rejects.toThrow(/Nothing to capture/);
    } finally {
      if (tty) Object.defineProperty(process.stdin, "isTTY", tty);
    }
    expect(readFileSync(path.join(dir, "inbox", "remember-to-check-the-pressure-valve.md"), "utf8"))
      .toContain("remember to check the pressure valve");
    expect(await run("list", "-t", "inbox")).toContain("remember to check");
  });

  it("imports, exports and converts datasets", async () => {
    const csv = path.join(dir, "..", `gnote-cli-${path.basename(dir)}.csv`);
    writeFileSync(csv, "tag,loop,cost\nFT-1,Loop A,10\nFT-2,Loop A,20\n");
    try {
      expect(await run("import", csv, "--title", "tag", "--links", "loop", "--key", "tag")).toContain("2 created");
      expect(await run("import", csv, "--title", "tag", "--links", "loop", "--key", "tag")).toContain("2 unchanged");
      const out = JSON.parse(await run("export", "has:cost", "--columns", "title,cost"));
      expect(out).toEqual([{ title: "FT-1", cost: 10 }, { title: "FT-2", cost: 20 }]);
      await run("convert", csv, path.join(dir, "out.yaml"));
      expect(readFileSync(path.join(dir, "out.yaml"), "utf8")).toContain("tag: FT-1");
    } finally {
      rmSync(csv, { force: true });
    }
  });
});
