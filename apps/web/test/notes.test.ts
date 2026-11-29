import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import {
  articleFromMarkdown,
  checkLinks,
  contentPages,
  crawlerFiles,
  loadContent,
  noteFromMarkdown,
  SHEETS,
} from "../build/notes.ts";
import { CATALOGUE } from "./fixtures.ts";

const NOTE = [
  "# Research notes: Example Fabric",
  "",
  "Page: `design/materials/v1/example.html` · written 1 Jan 2000 · sources opened 1 Jan 2000.",
  "",
  "Topic outline started from a synthetic series ([One](https://a.example/one)).",
  "",
  "## Research files",
  "",
  "- `research/example.md`",
  "",
  "## Sources (2, numbered as on the page)",
  "",
  "1. [Source one](https://a.example/1) — undated",
  "2. [Source two](https://a.example/2)",
  "",
].join("\n");

const ARTICLE = [
  "# Example",
  "",
  "A synthetic subtitle",
  "",
  "The lede, with a source [^1].",
  "",
  "- **Maker:** Example Maker [^2]",
  "- **Weights:** 100 g/m² [^1]",
  "",
  "## How it's built {#build}",
  "",
  "Text [^1][^2]. See [the hub](/fabrics#build).",
  "",
  "### A detail {#detail}",
  "",
  "More text.",
  "",
].join("\n");

const found = SHEETS.find((s) => s.id === "ultra");
if (!found) throw new Error("no ultra sheet");
const sheet = found;

describe("noteFromMarkdown", () => {
  it("takes the numbered sources, the series credit and the date the note was written", () => {
    const note = noteFromMarkdown("/fabrics/example", NOTE);
    expect(note.sources).toHaveLength(2);
    expect(note.sources[0]).toEqual([
      { kind: "link", href: "https://a.example/1", content: [{ kind: "text", text: "Source one" }] },
      { kind: "text", text: " — undated" },
    ]);
    expect(note.credit[0]).toEqual({ kind: "text", text: "Topic outline started from a synthetic series (" });
    expect(note.written).toBe("1 Jan 2000");
  });

  it("refuses a note with no credit, no written date or no numbered sources", () => {
    expect(() => noteFromMarkdown("/x", NOTE.replace("Topic outline", "Outline"))).toThrow(/credit/);
    expect(() => noteFromMarkdown("/x", NOTE.replace("written 1 Jan 2000", "written soon"))).toThrow(/date/);
    expect(() => noteFromMarkdown("/x", NOTE.replace(/1\. \[Source one[^\n]*\n2\. [^\n]*\n/, ""))).toThrow(/Sources/);
  });
});

describe("articleFromMarkdown", () => {
  const note = noteFromMarkdown("/fabrics/example", NOTE);

  it("reads the title, subtitle, lede, at-a-glance list and contents, and joins the note's sources", () => {
    const article = articleFromMarkdown(sheet, ARTICLE, note);
    expect(article.title).toBe("Example");
    expect(article.subtitle).toBe("A synthetic subtitle");
    expect(article.lede[0]).toEqual({ kind: "text", text: "The lede, with a source " });
    expect(article.glance.map((g) => g.term)).toEqual(["Maker", "Weights"]);
    expect(article.glance[0]?.value[0]).toEqual({ kind: "text", text: "Example Maker " });
    expect(article.toc).toEqual([{ id: "build", text: "How it's built" }]);
    expect(article.blocks[0]).toMatchObject({ kind: "heading", level: 2, id: "build" });
    expect(article.sources).toBe(note.sources);
    expect(article.credit).toBe(note.credit);
    expect(article.updated).toBe("1 Jan 2000");
  });

  it("refuses a section heading without an anchor, a repeated anchor, or a reference past the last source", () => {
    expect(() => articleFromMarkdown(sheet, ARTICLE.replace(" {#build}", ""), note)).toThrow(/anchor/);
    expect(() => articleFromMarkdown(sheet, ARTICLE.replace("{#detail}", "{#build}"), note)).toThrow(/twice/);
    expect(() => articleFromMarkdown(sheet, ARTICLE.replace("Text [^1]", "Text [^3]"), note)).toThrow(/source 3/);
    expect(() => articleFromMarkdown(sheet, ARTICLE.replace("{#detail}", "{#src-1}"), note)).toThrow(/reserved/);
  });

  it("refuses an article without its subtitle and lede, or an at-a-glance item without a bold term", () => {
    expect(() => articleFromMarkdown(sheet, "# T\n\n## A {#a}\n", note)).toThrow(/subtitle/);
    expect(() => articleFromMarkdown(sheet, ARTICLE.replace("- **Maker:** ", "- "), note)).toThrow(/term/);
  });
});

function contentDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "cj-content-"));
  mkdirSync(join(dir, "articles"));
  for (const s of SHEETS) {
    writeFileSync(join(dir, `${s.id}.md`), NOTE);
    writeFileSync(join(dir, "articles", `${s.id}.md`), ARTICLE.replace("# Example", `# Synthetic ${s.id}`));
  }
  // Working notes that must never be read.
  mkdirSync(join(dir, "research"));
  writeFileSync(join(dir, "research", "x.md"), "| not | parseable |");
  return dir;
}

describe("loadContent", () => {
  it("reads each sheet's article and research note by name, in sheet order, and nothing else", () => {
    const dir = contentDir();
    const loaded = loadContent(dir);
    expect(loaded.articles.map((a) => a.sheet.path)).toEqual(SHEETS.map((s) => s.path));
    expect(loaded.articles[1]?.prev).toEqual(SHEETS[0]);
    expect(loaded.articles[1]?.next).toEqual(SHEETS[2]);
    // The hub's sources are too many to fit its page budget (N2), so they are listed on /sources.
    const [hub, other] = loaded.articles;
    expect(hub?.sourcesPath).toBe("/sources");
    expect(JSON.stringify(hub?.lede)).toContain('"base":"/sources"');
    expect(other?.sourcesPath).toBe(other?.sheet.path);
    expect(JSON.stringify(other?.lede)).not.toContain('"base"');
    expect(loaded.files.map((f) => relative(dir, f))).toEqual(
      SHEETS.flatMap((s) => [`${s.id}.md`, `articles/${s.id}.md`]),
    );
  });
});

describe("checkLinks", () => {
  const { articles } = loadContent(contentDir());

  it("accepts links to known pages and anchors, including sources", () => {
    expect(() => checkLinks(articles, ["/uhmwpe-backpacks", "/bags/example-pack-30l"])).not.toThrow();
  });

  it("refuses a link to the hub's sources on the hub itself, where they are not listed", () => {
    const broken = articles.map((a, i) =>
      i === 1 ? { ...a, lede: [{ kind: "link" as const, href: "/fabrics#src-1", content: [] }] } : a,
    );
    expect(() => checkLinks(broken, [])).toThrow(/src-1/);
    const fine = articles.map((a, i) =>
      i === 1 ? { ...a, lede: [{ kind: "link" as const, href: "/sources#src-1", content: [] }] } : a,
    );
    expect(() => checkLinks(fine, [])).not.toThrow();
  });

  it("refuses a link to a page or an anchor the site does not have", () => {
    const broken = articles.map((a, i) =>
      i === 0 ? { ...a, lede: [{ kind: "link" as const, href: "/fabrics/ultra#nowhere", content: [] }] } : a,
    );
    expect(() => checkLinks(broken, [])).toThrow(/nowhere/);
    const missing = articles.map((a, i) =>
      i === 0 ? { ...a, lede: [{ kind: "link" as const, href: "/fabrics/missing", content: [] }] } : a,
    );
    expect(() => checkLinks(missing, [])).toThrow(/missing/);
  });

  const withLede = (path: string, href: string) =>
    articles.map((a) => (a.sheet.path === path ? { ...a, lede: [{ kind: "link" as const, href, content: [] }] } : a));

  it("resolves a relative link against the article's own URL, as the browser does", () => {
    // From /fabrics/graflyte, `ultra#sources` is /fabrics/ultra#sources.
    expect(() => checkLinks(withLede("/fabrics/graflyte", "ultra#sources"), [])).not.toThrow();
    expect(() => checkLinks(withLede("/fabrics/graflyte", "ultra#nowhere"), [])).toThrow(/ultra#nowhere/);
  });

  it("checks an absolute link to the site's own origin as same-site, and leaves other origins alone", () => {
    expect(() => checkLinks(withLede("/fabrics/graflyte", "https://carryjournal.com/fabrics/missing"), [])).toThrow(
      /carryjournal\.com\/fabrics\/missing/,
    );
    expect(() =>
      checkLinks(withLede("/fabrics/graflyte", "https://carryjournal.com/fabrics/ultra#sources"), []),
    ).not.toThrow();
    expect(() => checkLinks(withLede("/fabrics/graflyte", "https://a.example/missing#x"), [])).not.toThrow();
  });
});

describe("contentPages", () => {
  const pages = contentPages(loadContent(contentDir()), CATALOGUE);

  it("adds one page per sheet, about and sources, each titled once", () => {
    expect(pages.map((p) => p.file)).toEqual([
      "fabrics.html",
      "fabrics/nylon.html",
      "fabrics/polyester.html",
      "fabrics/x-pac.html",
      "fabrics/ecopak.html",
      "fabrics/uhmwpe.html",
      "fabrics/ultra.html",
      "fabrics/graflyte.html",
      "fabrics/dcf.html",
      "fabrics/compare.html",
      "glossary.html",
      "about.html",
      "sources.html",
    ]);
    expect(new Set(pages.map((p) => p.title)).size).toBe(pages.length);
    expect(new Set(pages.map((p) => p.description)).size).toBe(pages.length);
  });

  it("lists the hub's sources on the sources page", () => {
    const sources = pages.find((p) => p.file === "sources.html")?.page;
    const content = sources?.kind === "content" ? sources.content : undefined;
    expect(content?.kind === "sources" && content.hubSources).toHaveLength(2);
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
