import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { contentPages, crawlerFiles, FABRIC_IDS, loadNotes, noteFromMarkdown } from "../build/notes.ts";
import { CATALOGUE } from "./fixtures.ts";

const NOTE = [
  "# Research notes: Example Fabric",
  "",
  "Page: `design/materials/v1/example.html` · written 1 Jan 2000.",
  "",
  "Topic outline started from a synthetic series ([One](https://a.example/one)).",
  "",
  "## Research files",
  "",
  "- `research/example.md`",
  "",
  "## Decisions and corrections",
  "",
  "- A decision.",
  "",
  "## Sources (2, numbered as on the page)",
  "",
  "1. [Source one](https://a.example/1)",
  "2. [Source two](https://a.example/2)",
  "",
].join("\n");

describe("noteFromMarkdown", () => {
  it("takes the title from the # heading and counts the numbered sources", () => {
    const note = noteFromMarkdown("/fabrics/example", NOTE);
    expect(note.title).toBe("Example Fabric");
    expect(note.path).toBe("/fabrics/example");
    expect(note.sources).toBe(2);
    expect(note.blocks[0]).toEqual({
      kind: "heading",
      level: 1,
      content: [{ kind: "text", text: "Research notes: Example Fabric" }],
    });
  });

  it("leaves out the line naming the local mock page and the section listing unpublished research files", () => {
    const text = JSON.stringify(noteFromMarkdown("/fabrics/example", NOTE).blocks);
    expect(text).not.toContain("design/");
    expect(text).not.toContain("Research files");
    expect(text).not.toContain("research/example.md");
    expect(text).toContain("Decisions and corrections");
    expect(text).toContain("Topic outline");
  });

  it("refuses a note that does not start with its one # heading, or has no sources list", () => {
    expect(() => noteFromMarkdown("/x", "Text first\n\n# Title\n\n## Sources\n\n1. [a](https://a.example/)")).toThrow(
      /heading/,
    );
    expect(() => noteFromMarkdown("/x", "# A\n\n# B\n\n## Sources\n\n1. [a](https://a.example/)")).toThrow(/heading/);
    expect(() => noteFromMarkdown("/x", "# A\n\ntext")).toThrow(/Sources/);
  });
});

function contentDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "cj-notes-"));
  const sourceNote = (title: string) => NOTE.replace("Example Fabric", title);
  for (const id of ["index", ...FABRIC_IDS, "compare", "glossary"]) {
    writeFileSync(join(dir, `${id}.md`), sourceNote(`Synthetic ${id}`));
  }
  // Working notes that must never be read.
  mkdirSync(join(dir, "research"));
  writeFileSync(join(dir, "research", "x.md"), "| not | parseable |");
  return dir;
}

describe("loadNotes", () => {
  it("reads the hub, the eight fabric notes in order, the comparison and the glossary, and nothing else", () => {
    const loaded = loadNotes(contentDir());
    expect(loaded.hub.path).toBe("/fabrics");
    expect(loaded.fabrics.map((n) => n.path)).toEqual(FABRIC_IDS.map((id) => `/fabrics/${id}`));
    expect(loaded.compare.path).toBe("/fabrics/compare");
    expect(loaded.glossary.path).toBe("/glossary");
    expect(loaded.files.map((f) => f.split("/").pop())).toEqual([
      "index.md",
      ...FABRIC_IDS.map((id) => `${id}.md`),
      "compare.md",
      "glossary.md",
    ]);
  });
});

describe("contentPages", () => {
  const notes = loadNotes(contentDir());
  const pages = contentPages(notes, CATALOGUE);

  it("adds the index, one page per note, the comparison, the glossary, about and sources, each titled once", () => {
    expect(pages.map((p) => p.file)).toEqual([
      "fabrics.html",
      ...FABRIC_IDS.map((id) => `fabrics/${id}.html`),
      "fabrics/compare.html",
      "glossary.html",
      "about.html",
      "sources.html",
    ]);
    expect(new Set(pages.map((p) => p.title)).size).toBe(pages.length);
    expect(new Set(pages.map((p) => p.description)).size).toBe(pages.length);
    expect(pages[1]?.title).toBe("Synthetic ultra · Fabric notes · Carry Journal");
  });

  it("gives about the model and maker counts and sources every maker with its models, from the export only", () => {
    const about = pages.find((p) => p.file === "about.html")?.page;
    expect(about).toEqual({ kind: "content", content: { kind: "about", models: 2, makers: 2 } });
    const sources = pages.find((p) => p.file === "sources.html")?.page;
    expect(sources?.kind === "content" && sources.content.kind === "sources" && sources.content.makers).toEqual([
      { brand: "Example Maker", models: [{ name: "Example Pack 30L", slug: "example-pack-30l" }] },
      { brand: "Second Maker", models: [{ name: 'Test Bag <20L> & "Co"', slug: "test-bag-20l" }] },
    ]);
  });

  it("thanks the series the hub credits, from the hub's own text", () => {
    const sources = pages.find((p) => p.file === "sources.html")?.page;
    expect(JSON.stringify(sources)).toContain("Topic outline started from a synthetic series");
  });
});

describe("crawlerFiles", () => {
  it("lists every page but the 404 page in sitemap.xml, at absolute URLs, and points robots.txt to it", () => {
    const files = crawlerFiles(["uhmwpe-backpacks.html", "bags/a-b.html", "fabrics/ultra.html", "404.html"]);
    expect(files.get("sitemap.xml")).toBe(
      [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        "<url><loc>https://carryjournal.com/uhmwpe-backpacks</loc></url>",
        "<url><loc>https://carryjournal.com/bags/a-b</loc></url>",
        "<url><loc>https://carryjournal.com/fabrics/ultra</loc></url>",
        "</urlset>",
        "",
      ].join("\n"),
    );
    expect(files.get("robots.txt")).toBe("User-agent: *\nAllow: /\n\nSitemap: https://carryjournal.com/sitemap.xml\n");
  });

  it("refuses a file that is not a page", () => {
    expect(() => crawlerFiles(["a/b/c.html"])).toThrow(/page/);
  });
});
