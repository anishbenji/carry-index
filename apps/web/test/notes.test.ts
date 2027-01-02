import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  articleFromMarkdown,
  blockInlines,
  CONTENT_SIGNALS_PREAMBLE,
  checkLinks,
  contentPages,
  crawlerFiles,
  loadContent,
  MAX_FIGURES,
  MAX_TOTAL_FIGURE_BYTES,
  noteFromMarkdown,
  pageDates,
  SECURITY_TXT_EXPIRES,
  SHEETS,
  withBags,
} from "../build/notes.ts";
import { pagePath } from "../src/content-routes.ts";
import type { Block, Inline } from "../src/markdown.ts";
import { inlineText } from "../src/markdown.ts";
import { CATALOGUE } from "./fixtures.ts";

const NOTE = [
  "# Research notes: Example Fabric",
  "",
  "Page: `design/materials/v1/example.html` · written 1 Jan 2000 · sources opened 1 Jan 2000.",
  "",
  "Thanks to u/strandedvariable for the r/ManyBaggers series ([One](https://example.com/one)).",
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

const KEYED_NOTE = NOTE.replace("## Sources (2, numbered as on the page)", "## Sources")
  .replace("1. [Source one]", "- `source-one` [Source one]")
  .replace("2. [Source two]", "- `source-two` [Source two]");
const KEYED_ARTICLE = ARTICLE.replaceAll("[^1]", "[^source-one]").replaceAll("[^2]", "[^source-two]");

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
    expect(note.credit?.[0]).toEqual({
      kind: "text",
      text: "Thanks to u/strandedvariable for the r/ManyBaggers series (",
    });
    expect(note.written).toBe("1 Jan 2000");
  });

  it("takes the series credit, not an unrelated acknowledgement placed before it (gate r1 P3)", () => {
    const note = noteFromMarkdown(
      "/fabrics/example",
      NOTE.replace(
        "Thanks to u/strandedvariable",
        "Thanks to a synthetic tester for the photos.\n\nThanks to u/strandedvariable",
      ),
    );
    expect(note.credit?.[0]).toEqual({
      kind: "text",
      text: "Thanks to u/strandedvariable for the r/ManyBaggers series (",
    });
  });

  it("marks only explicitly quoted outbound titles in the numbered sources list, leaving ordinary links unmarked", () => {
    const withSources = NOTE.replace(
      /1\. \[Source one[^\n]*\n2\. [^\n]*/,
      [
        "1. [Ordinary commentary link](https://maker.example.com/1)",
        '2. ["I found no lighter bag"](https://reviews.example.com/2)',
        '3. Example Reviews — *["I found no lighter bag"](https://reviews.example.com/3)*',
        "4. “*[I found no lighter bag](https://reviews.example.com/4)*”",
        "5. **[“I found no lighter bag”](https://reviews.example.com/5)**",
        '6. [When I checked — "Quoted part"](https://maker.example.com/6)',
        '7. ["I found no"](/about)',
      ].join("\n"),
    );
    const note = noteFromMarkdown("/fabrics/example", withSources);
    const linkCited = (item: (typeof note.sources)[number] | undefined): boolean[] => {
      const out: boolean[] = [];
      const walk = (nodes: (typeof note.sources)[number] | undefined) => {
        for (const n of nodes ?? []) {
          if (n.kind === "link") out.push(n.cite === true);
          else if ("content" in n) walk(n.content);
        }
      };
      walk(item);
      return out;
    };
    expect(linkCited(note.sources[0])).toEqual([false]);
    expect(linkCited(note.sources[1])).toEqual([true]);
    expect(linkCited(note.sources[2])).toEqual([true]);
    expect(linkCited(note.sources[3])).toEqual([true]);
    expect(linkCited(note.sources[4])).toEqual([true]);
    expect(linkCited(note.sources[5])).toEqual([false]);
    expect(linkCited(note.sources[6])).toEqual([false]);
  });

  it("refuses a note with no credit, no written date or no numbered sources", () => {
    expect(() => noteFromMarkdown("/x", NOTE.replace("Thanks to", "With thanks to"))).toThrow(/credit/);
    expect(() =>
      noteFromMarkdown("/x", NOTE.replace("Thanks to u/strandedvariable", "Thanks to a synthetic tester")),
    ).toThrow(/^\/x: the research note has no series credit/);
    expect(() =>
      noteFromMarkdown("/x", NOTE.replace("Thanks to u/strandedvariable", "Thanks to u/strandedvariable2")),
    ).toThrow(/series credit/);
    expect(() =>
      noteFromMarkdown("/x", NOTE.replace("Thanks to u/strandedvariable", "Thanks to u/strandedvariable-helper")),
    ).toThrow(/^\/x: the research note has no series credit/);
    const displaced = noteFromMarkdown(
      "/x",
      NOTE.replace(
        "Thanks to u/strandedvariable",
        "Thanks to u/strandedvariable-helper for the photos.\n\nThanks to u/strandedvariable for the photos.\n\nThanks to u/strandedvariable",
      ),
    );
    expect(displaced.credit?.[0]).toEqual({
      kind: "text",
      text: "Thanks to u/strandedvariable for the r/ManyBaggers series (",
    });
    expect(() =>
      noteFromMarkdown(
        "/x",
        NOTE.replace(
          "Thanks to u/strandedvariable for the r/ManyBaggers series",
          "Thanks to u/strandedvariable for the photos",
        ),
      ),
    ).toThrow(/^\/x: the research note has no series credit/);
    expect(() => noteFromMarkdown("/x", NOTE.replace("written 1 Jan 2000", "written soon"))).toThrow(/date/);
    expect(() => noteFromMarkdown("/x", NOTE.replace("written 1 Jan 2000", "written 31 Feb 2000"))).toThrow(/date/);
    expect(() => noteFromMarkdown("/x", NOTE.replace("written 1 Jan 2000", "written 31 Feb 2000"))).toThrow(
      /^\/x: the research note's written date is not a real day \(31 Feb 2000\)/,
    );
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
    expect(article.toc).toEqual([{ id: "build", text: "How it’s built" }]);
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

  it("checks citations and links inside Markdown table group headings, and rebases hub group citations", () => {
    const withGroup = (groupHeading: string) =>
      `${ARTICLE}\n\n## Table {#tbl}\n\n| A | B |\n| --- | --- |\n| **${groupHeading}** | |\n| x | 1 |\n`;
    expect(() => articleFromMarkdown(sheet, withGroup("Group [^3]"), note)).toThrow(/source 3/);
    const dir = contentDir();
    writeFileSync(join(dir, "articles", "index.md"), withGroup("Group [^1]").replace("# Example", "# Synthetic index"));
    const loaded = loadContent(dir);
    const hub = loaded.articles[0];
    const table = hub?.blocks.find((b) => b.kind === "table");
    expect(table?.kind === "table" && JSON.stringify(table.groups)).toContain('"base":"/sources"');
    const broken = withGroup("Group [missing](/fabrics/missing)");
    const badArticle = articleFromMarkdown(sheet, broken, note);
    expect(() => checkLinks([badArticle], [])).toThrow(/points at nothing the site builds/);
  });

  it("refuses an article without its subtitle and lede, or an at-a-glance item without a bold term", () => {
    expect(() => articleFromMarkdown(sheet, "# T\n\n## A {#a}\n", note)).toThrow(/subtitle/);
    expect(() => articleFromMarkdown(sheet, ARTICLE.replace("- **Maker:** ", "- "), note)).toThrow(/term/);
  });
});

const made: string[] = [];
// Temp dirs are created at collection time, so cleanup must run in afterAll, not afterEach.
afterAll(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  made.push(dir);
  return dir;
}

function contentDir(): string {
  const dir = tempDir("cj-content-");
  mkdirSync(join(dir, "articles"));
  for (const s of SHEETS) {
    const makerNote = s.parent !== undefined;
    writeFileSync(join(dir, `${s.id}.md`), makerNote ? KEYED_NOTE : NOTE);
    const article = makerNote ? KEYED_ARTICLE : ARTICLE;
    writeFileSync(join(dir, "articles", `${s.id}.md`), article.replace("# Example", `# Synthetic ${s.id}`));
  }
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

describe("maker note source keys", () => {
  function load(note: string, article: string) {
    const dir = contentDir();
    const makerSheet = SHEETS.find((s) => s.parent !== undefined);
    if (!makerSheet) throw new Error("no maker sheet");
    writeFileSync(join(dir, `${makerSheet.id}.md`), note);
    writeFileSync(join(dir, "articles", `${makerSheet.id}.md`), article);
    const loaded = loadContent(dir).articles.find((a) => a.sheet.id === makerSheet.id);
    if (!loaded) throw new Error("no maker article");
    return loaded;
  }

  it("rejects a citation with no matching source key", () => {
    expect(() => load(KEYED_NOTE, KEYED_ARTICLE.replace("[^source-two]", "[^missing]"))).toThrow(/unknown source key/);
    expect(() => load(KEYED_NOTE, KEYED_ARTICLE.replace("# Example", "# Example [^missing]"))).toThrow(
      /unknown source key/,
    );
  });

  it.each(["[^source-one", "[^missing", "[^source one]"])(
    "rejects malformed citation %s even when the listed sources are used",
    (citation) => {
      expect(() => load(KEYED_NOTE, `${KEYED_ARTICLE}\nText ${citation}.\n`)).toThrow(/invalid keyed source citation/);
    },
  );

  it.each(["# Example", "A synthetic subtitle", "**Maker:"])(
    "rejects a citation in the text-only field %s",
    (field) => {
      expect(() => load(KEYED_NOTE, KEYED_ARTICLE.replace(field, `${field} [^source-one]`))).toThrow(
        /cannot cite a source/,
      );
    },
  );

  it("groups neighbouring keyed citations together in writing order", () => {
    const article = load(KEYED_NOTE, `${KEYED_ARTICLE}\nText [^source-two][^source-one].\n`);
    const last = article.blocks.at(-1);
    expect(last?.kind === "paragraph" && last.content.filter((inline) => inline.kind === "refs")).toEqual([
      { kind: "refs", numbers: [2, 1] },
    ]);
  });

  it("rejects a doubled key within one group of citations", () => {
    expect(() => load(KEYED_NOTE, `${KEYED_ARTICLE}\nText [^source-one][^source-one].\n`)).toThrow(
      /duplicate source key in citation/,
    );
  });

  it("rejects two source definitions with the same key", () => {
    const note = `${KEYED_NOTE}\n- \`source-one\` [Other source](https://example.com/other)\n`;
    expect(() => load(note, KEYED_ARTICLE)).toThrow(/duplicate source key/);
  });

  it("rejects a source key that is never cited", () => {
    const note = `${KEYED_NOTE}- \`unused\` [Unused source](https://example.com/unused)\n`;
    expect(() => load(note, `${KEYED_ARTICLE}\nA code sample: \`[^unused]\`.\n`)).toThrow(/unused source key/);
  });

  it("requires a key on each source and rejects numbered citations", () => {
    expect(() => load(KEYED_NOTE.replace("`source-one` ", ""), KEYED_ARTICLE)).toThrow(/source 1 needs a key/);
    expect(() => load(KEYED_NOTE, KEYED_ARTICLE.replace("[^source-one]", "[^1]"))).toThrow(
      /invalid keyed source citation/,
    );
  });

  it.each([
    { first: "alpha", second: "beta", alpha: 3, beta: 4 },
    { first: "beta", second: "alpha", alpha: 4, beta: 3 },
  ])(
    "keeps the citations with their own sources when $first merges before $second",
    ({ first, second, alpha, beta }) => {
      const batches = [first, second];
      const additions = batches.map((key) => `- \`${key}\` [${key}](https://example.com/${key})\n`).join("\n");
      const article = load(KEYED_NOTE + additions, `${KEYED_ARTICLE}\n[^alpha][^beta]\n`);
      expect(article.lede).toContainEqual({ kind: "refs", numbers: [1] });
      expect(article.sources.slice(2).map(inlineText)).toEqual(batches);
      expect(article.blocks.at(-1)).toEqual({ kind: "paragraph", content: [{ kind: "refs", numbers: [alpha, beta] }] });
    },
  );
});

const FIGURE = (title: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10" width="40" height="20"><title>${title}</title>` +
  '<metadata>synthetic provenance</metadata><rect width="20" height="10"/></svg>';

const WITH_FIGURES = ARTICLE.replace(
  "## How it's built {#build}\n",
  "## How it's built {#build}\n\n!figure one | Alt one | Caption one | Not to scale\n!figure two | Alt two | Caption two\n",
).replace("More text.", "More text.\n\n!figure one | Alt again | Caption again");

function contentDirWith(article: string, figures?: Record<string, string>): string {
  const dir = contentDir();
  writeFileSync(join(dir, "articles", "ultra.md"), article);
  if (figures) {
    mkdirSync(join(dir, "figures"));
    for (const [name, svg] of Object.entries(figures)) writeFileSync(join(dir, "figures", `${name}.svg`), svg);
  }
  return dir;
}

const figureBlocks = (blocks: readonly Block[]) => blocks.filter((b) => b.kind === "figures");
const errorOf = (run: () => unknown): string => {
  try {
    run();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return "";
};

describe("figures in an article", () => {
  it("serves each named figure from the site's own origin with its size, and ships its cleaned file once", () => {
    const dir = contentDirWith(WITH_FIGURES, { one: FIGURE("Synthetic one"), two: FIGURE("Synthetic two") });
    const loaded = loadContent(dir);
    const ultra = loaded.articles.find((a) => a.sheet.id === "ultra");
    const [row, single] = figureBlocks(ultra?.blocks ?? []);
    expect(row).toMatchObject({
      kind: "figures",
      items: [
        { name: "one", alt: "Alt one", caption: "Caption one", note: "Not to scale" },
        { name: "two", alt: "Alt two", caption: "Caption two" },
      ],
    });
    expect(row?.kind === "figures" && row.items.map((f) => f.image)).toEqual([
      { src: "/fabrics/figures/one.svg", width: 40, height: 20, eager: true },
      { src: "/fabrics/figures/two.svg", width: 40, height: 20, eager: true },
    ]);
    expect(single?.kind === "figures" && single.items.map((f) => f.image)).toEqual([
      { src: "/fabrics/figures/one.svg", width: 40, height: 20, eager: false },
    ]);
    expect([...loaded.figures.keys()]).toEqual(["fabrics/figures/one.svg", "fabrics/figures/two.svg"]);
    expect(loaded.figures.get("fabrics/figures/one.svg")).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10" width="40" height="20"><title>Synthetic one</title>' +
        '<rect width="20" height="10"/></svg>',
    );
    expect(loaded.files.map((f) => relative(dir, f)).filter((f) => f.startsWith("figures/"))).toEqual([
      "figures/one.svg",
      "figures/two.svg",
    ]);
  });

  it("loads the first figures at once only when they are in the first section, after its opening text too", () => {
    const after = ARTICLE.replace(
      "Text [^1][^2]. See [the hub](/fabrics#build).",
      "Text [^1][^2]. See [the hub](/fabrics#build).\n\n!figure one | Alt | Caption\n\nMore.\n\n!figure two | Alt | Caption",
    );
    const first = loadContent(contentDirWith(after, { one: FIGURE("One"), two: FIGURE("Two") })).articles.find(
      (a) => a.sheet.id === "ultra",
    );
    expect(figureBlocks(first?.blocks ?? []).map((b) => b.kind === "figures" && b.items[0]?.image?.eager)).toEqual([
      true,
      false,
    ]);
    const later = ARTICLE.replace("More text.", "More text.\n\n## Later {#later}\n\n!figure one | Alt | Caption");
    const second = loadContent(contentDirWith(later, { one: FIGURE("One") })).articles.find(
      (a) => a.sheet.id === "ultra",
    );
    expect(figureBlocks(second?.blocks ?? []).map((b) => b.kind === "figures" && b.items[0]?.image?.eager)).toEqual([
      false,
    ]);
  });

  it("reads no figures folder when no article names a figure", () => {
    expect(loadContent(contentDir()).figures.size).toBe(0);
  });

  it("never quotes an unresolved figure name in the error (r19, P2)", () => {
    const article = WITH_FIGURES.replace("!figure two", "!figure synthetic-unlisted-name");
    const message = errorOf(() => loadContent(contentDirWith(article, { one: FIGURE("Synthetic one") })));
    expect(message).toMatch(
      /articles\/ultra\.md: line 13: no figure \(a name of 23 characters\) in content\/materials\/figures$/,
    );
    expect(message).not.toContain("synthetic-unlisted-name");
    expect(message).not.toContain("unlisted");
  });

  it("stops on a malformed figure line, naming the article file and line", () => {
    const dir = contentDirWith(WITH_FIGURES.replace("!figure two", "!figure ../two"), { one: FIGURE("One") });
    expect(() => loadContent(dir)).toThrow(
      /articles\/ultra\.md: markdown line 13: a figure name of 6 characters is not a base name/,
    );
  });

  it.each([
    [
      "a script",
      '<svg viewBox="0 0 1 1" width="1" height="1"><title>T</title><script>x()</script></svg>',
      /not a figure: an element not on the allow-list \(a name of 6 characters\) is not allowed/,
    ],
    [
      "an external reference",
      '<svg viewBox="0 0 1 1" width="1" height="1"><title>T</title><image href="https://a.example/i.png"/></svg>',
      /not a figure: an element not on the allow-list \(a name of 5 characters\) is not allowed/,
    ],
    [
      "animation",
      '<svg viewBox="0 0 1 1" width="1" height="1"><title>T</title><rect><animate attributeName="x"/></rect></svg>',
      /not a figure: an element not on the allow-list \(a name of 7 characters\) is not allowed/,
    ],
    ["no title", '<svg viewBox="0 0 1 1" width="1" height="1"><rect/></svg>', /no <title>/],
    ["an empty title", '<svg viewBox="0 0 1 1" width="1" height="1"><title> </title><rect/></svg>', /no <title>/],
    ["no width and height", '<svg viewBox="0 0 1 1"><title>T</title><rect/></svg>', /width and height/],
  ])("stops on a figure file with %s, naming the file", (_case, svg, error) => {
    const dir = contentDirWith(WITH_FIGURES, { one: svg, two: FIGURE("Two") });
    expect(() => loadContent(dir)).toThrow(new RegExp(`figures/one\\.svg: .*${error.source}`));
  });
});

describe("a figure file is read within the size cap, regular files only (35 r8, P2)", () => {
  it("refuses a figure far over 1 MB, naming the file, without decoding it whole", async () => {
    const { truncateSync } = await import("node:fs");
    const dir = contentDirWith(WITH_FIGURES, { one: FIGURE("One"), two: FIGURE("Two") });
    truncateSync(join(dir, "figures", "two.svg"), 64 * 1024 * 1024);
    expect(() => loadContent(dir)).toThrow(/figures\/two\.svg: not a figure: it is larger than 1,000,000 bytes/);
  });

  it("refuses a figure that is a symbolic link or not a regular file", async () => {
    const { symlinkSync, rmSync } = await import("node:fs");
    const linked = contentDirWith(WITH_FIGURES, { one: FIGURE("One"), two: FIGURE("Two") });
    rmSync(join(linked, "figures", "two.svg"));
    symlinkSync(join(linked, "figures", "one.svg"), join(linked, "figures", "two.svg"));
    expect(() => loadContent(linked)).toThrow(/figures\/two\.svg: not a figure: it is a link/);
    const folder = contentDirWith(WITH_FIGURES, { one: FIGURE("One") });
    mkdirSync(join(folder, "figures", "two.svg"));
    expect(() => loadContent(folder)).toThrow(/figures\/two\.svg: not a figure: it is not a regular file/);
  });
});

describe("the figures together stay within a count and a byte budget (35 r15, P2)", () => {
  const naming = (count: number) =>
    ARTICLE.replace(
      "## How it's built {#build}\n",
      `## How it's built {#build}\n\n${Array.from({ length: count }, (_, i) => `!figure f${i} | Alt ${i} | Caption ${i}`).join("\n\n")}\n`,
    );
  const files = (count: number, svg: (i: number) => string) =>
    Object.fromEntries(Array.from({ length: count }, (_, i) => [`f${i}`, svg(i)]));

  it("sets the caps well above what the notes use: 100 figures, 10 MB read", () => {
    expect(MAX_FIGURES).toBe(100);
    expect(MAX_TOTAL_FIGURE_BYTES).toBe(10_000_000);
  });

  it("reads up to MAX_FIGURES distinct figures, and stops on the next before reading it", () => {
    const fits = contentDirWith(
      naming(MAX_FIGURES),
      files(MAX_FIGURES, (i) => FIGURE(`F${i}`)),
    );
    expect(loadContent(fits).figures.size).toBe(MAX_FIGURES);
    const over = contentDirWith(
      naming(MAX_FIGURES + 1),
      files(MAX_FIGURES, (i) => FIGURE(`F${i}`)),
    );
    expect(() => loadContent(over)).toThrow(/^articles\/ultra\.md: line \d+: the articles name more than 100 figures$/);
  });

  it("stops once the figure files read add up to more than MAX_TOTAL_FIGURE_BYTES, naming the file, not its text", () => {
    const big = (i: number) => {
      const svg = FIGURE(`F${i}`).replace("synthetic provenance", "CJ-CANARY-");
      return svg.replace("<metadata>", `<metadata>${"x".repeat(999_000 - svg.length)}`);
    };
    expect(Buffer.byteLength(big(0), "utf8")).toBe(999_000);
    expect(loadContent(contentDirWith(naming(10), files(10, big))).figures.size).toBe(10);
    const over = contentDirWith(naming(11), files(11, big));
    let message = "";
    try {
      loadContent(over);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toBe("figures/f10.svg: the figures read add up to more than 10,000,000 bytes");
  });

  it("counts raw UTF-8 BOM bytes read before decoding toward MAX_TOTAL_FIGURE_BYTES (35 Sol r5, P3)", () => {
    const bomSvg = (i: number) => {
      const svg = FIGURE(`B${i}`);
      return `\uFEFF${svg.replace("<metadata>", `<metadata>${"x".repeat(100_000 - Buffer.byteLength(svg, "utf8"))}`)}`;
    };
    expect(Buffer.byteLength(bomSvg(0), "utf8")).toBe(100_003);
    expect(() => loadContent(contentDirWith(naming(100), files(100, bomSvg)))).toThrow(
      /^figures\/f99\.svg: the figures read add up to more than 10,000,000 bytes$/,
    );
  });
});

describe("the notes are read through the guarded reader (35 r9, P1)", () => {
  it("refuses an article that is a link, naming it", async () => {
    const { symlinkSync } = await import("node:fs");
    const dir = contentDir();
    const article = join(dir, "articles", "ultra.md");
    const elsewhere = join(dir, "research", "x.md");
    rmSync(article);
    symlinkSync(elsewhere, article);
    expect(() => loadContent(dir)).toThrow(/^articles\/ultra\.md: it is a link$/);
  });

  it("refuses a figures folder that is a link", async () => {
    const { renameSync, symlinkSync } = await import("node:fs");
    const dir = contentDirWith(WITH_FIGURES, { one: FIGURE("One"), two: FIGURE("Two") });
    renameSync(join(dir, "figures"), join(dir, "real-figures"));
    symlinkSync(join(dir, "real-figures"), join(dir, "figures"));
    expect(() => loadContent(dir)).toThrow(/figures\/one\.svg: not a figure: it is a link/);
  });

  it("refuses a link between the repository root and the notes folder", async () => {
    const { mkdirSync, symlinkSync } = await import("node:fs");
    const root = tempDir("cj-content-root-");
    mkdirSync(join(root, "content"));
    symlinkSync(contentDir(), join(root, "content", "materials"));
    expect(() => loadContent(join(root, "content", "materials"), root)).toThrow(/it is a link$/);
  });
});

describe("checkLinks", () => {
  const { articles } = loadContent(contentDir());

  it("accepts links to known pages and anchors, including sources", () => {
    expect(() => checkLinks(articles, ["/backpacks/uhmwpe", "/bags/example-pack-30l"])).not.toThrow();
  });

  it("refuses a link to the hub's sources on the hub itself, where they are not listed", () => {
    const broken = articles.map((a, i) =>
      i === 1 ? { ...a, lede: [{ kind: "link" as const, href: "/fabrics#src-1", content: [] }] } : a,
    );
    expect(() => checkLinks(broken, [])).toThrow(
      "/fabrics/nylon: a same-site link of 14 characters points at nothing the site builds",
    );
    const fine = articles.map((a, i) =>
      i === 1 ? { ...a, lede: [{ kind: "link" as const, href: "/sources#src-1", content: [] }] } : a,
    );
    expect(() => checkLinks(fine, [])).not.toThrow();
  });

  it("refuses a link to a page or an anchor the site does not have", () => {
    const broken = articles.map((a, i) =>
      i === 0 ? { ...a, lede: [{ kind: "link" as const, href: "/fabrics/ultra#nowhere", content: [] }] } : a,
    );
    expect(() => checkLinks(broken, [])).toThrow(
      "/fabrics: a same-site link of 22 characters points at nothing the site builds",
    );
    const missing = articles.map((a, i) =>
      i === 0 ? { ...a, lede: [{ kind: "link" as const, href: "/fabrics/missing", content: [] }] } : a,
    );
    expect(() => checkLinks(missing, [])).toThrow(
      "/fabrics: a same-site link of 16 characters points at nothing the site builds",
    );
  });

  const withLede = (path: string, href: string) =>
    articles.map((a) => (a.sheet.path === path ? { ...a, lede: [{ kind: "link" as const, href, content: [] }] } : a));

  it("resolves a relative link against the article's own URL, as the browser does", () => {
    expect(() => checkLinks(withLede("/fabrics/graflyte", "ultra#sources"), [])).not.toThrow();
    expect(() => checkLinks(withLede("/fabrics/graflyte", "ultra#nowhere"), [])).toThrow(
      "/fabrics/graflyte: a same-site link of 13 characters points at nothing the site builds",
    );
  });

  it("checks an absolute link to the site's own origin as same-site, and leaves other origins alone", () => {
    expect(() => checkLinks(withLede("/fabrics/graflyte", "https://carryjournal.com/fabrics/missing"), [])).toThrow(
      "/fabrics/graflyte: a same-site link of 40 characters points at nothing the site builds",
    );
    expect(() =>
      checkLinks(withLede("/fabrics/graflyte", "https://carryjournal.com/fabrics/ultra#sources"), []),
    ).not.toThrow();
    expect(() => checkLinks(withLede("/fabrics/graflyte", "https://a.example/missing#x"), [])).not.toThrow();
  });
});

describe("checkLinks reads every rendered link and names none (35 r12, P1)", () => {
  const { articles } = loadContent(contentDir());
  const CANARY = "CJ-CANARY-r12";
  const link = (href: string) => [{ kind: "link" as const, href, content: [] }];
  const on = (path: string, patch: (a: (typeof articles)[number]) => Partial<(typeof articles)[number]>) =>
    articles.map((a) => (a.sheet.path === path ? { ...a, ...patch(a) } : a));
  const messageOf = (run: () => unknown): string => {
    try {
      run();
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
    return "no error";
  };

  it("checks the links in an article's sources and its credit, not only its prose", () => {
    const sources = on("/fabrics/ultra", (a) => ({ sources: [...a.sources, link(`/fabrics/${CANARY}`)] }));
    expect(messageOf(() => checkLinks(sources, []))).toBe(
      "/fabrics/ultra sources: a same-site link of 22 characters points at nothing the site builds",
    );
    const credit = on("/fabrics/ultra", () => ({ credit: link(`/fabrics/${CANARY}`) }));
    expect(messageOf(() => checkLinks(credit, []))).toBe(
      "/fabrics/ultra credit: a same-site link of 22 characters points at nothing the site builds",
    );
  });

  it("checks the hub's credit on /sources too, where it shows as the thanks (35 r12, P3)", () => {
    const hub = on("/fabrics", () => ({ credit: link("#build") }));
    const message = messageOf(() => checkLinks(hub, []));
    expect(message).toBe(
      "/fabrics credit on /sources: a same-site link of 6 characters points at nothing the site builds",
    );
    expect(message).not.toContain("#build");
    expect(() =>
      checkLinks(
        on("/fabrics", () => ({ credit: link("/fabrics#build") })),
        [],
      ),
    ).not.toThrow();
  });

  it("refuses a same-site link with a query, even to a page the site builds", () => {
    for (const href of ["/fabrics/ultra?token=secret", "https://carryjournal.com/fabrics/ultra?token=secret"]) {
      const message = messageOf(() =>
        checkLinks(
          on("/fabrics/graflyte", () => ({ lede: link(href) })),
          [],
        ),
      );
      expect(message, href).toBe(`/fabrics/graflyte: a same-site link of ${href.length} characters carries a query`);
    }
  });

  it("names a broken link only by its length", () => {
    const message = messageOf(() =>
      checkLinks(
        on("/fabrics", () => ({ lede: link(`/fabrics/ultra#${CANARY}`) })),
        [],
      ),
    );
    expect(message).toBe("/fabrics: a same-site link of 28 characters points at nothing the site builds");
    expect(message).not.toContain(CANARY);
  });
});

describe("loadContent names the research note a problem is in, never its text (35 r12, P1)", () => {
  it("stops on a source link with a signed query, naming the note and line only", () => {
    const dir = contentDir();
    writeFileSync(
      join(dir, "ultra.md"),
      NOTE.replace("https://a.example/2", "https://a.example/2?X-Amz-Signature=deadbeef"),
    );
    let message = "no error";
    try {
      loadContent(dir);
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toBe(
      "ultra.md: markdown line 14: a link target of 44 characters does not follow the public URL rule",
    );
    expect(message).not.toContain("deadbeef");
  });

  it("refuses a folder outside the repository root", () => {
    const root = tempDir("cj-content-root-");
    expect(() => loadContent(contentDir(), root)).toThrow(
      /^\(a name of 2 characters\)\/cj-content-[^/]+: it is not a plain folder inside the root$/,
    );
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
      "fabrics/canvas.html",
      "fabrics/nylon-makers.html",
      "fabrics/polyester-makers.html",
      "fabrics/compare.html",
      "glossary.html",
      "learn.html",
      "about.html",
      "sources.html",
      "sources/makers.html",
    ]);
    expect(new Set(pages.map((p) => p.title)).size).toBe(pages.length);
    expect(new Set(pages.map((p) => p.description)).size).toBe(pages.length);
  });

  it("lists every fabric note page on Learn, by its title, in sheet order", () => {
    const learn = pages.find((p) => p.file === "learn.html")?.page;
    const notes = pages.flatMap((p) =>
      p.page.kind === "content" &&
      p.page.content.kind === "article" &&
      /^fabrics\/[a-z0-9-]+\.html$/.test(p.file) &&
      p.file !== "fabrics/compare.html" &&
      p.page.content.article.sheet.parent === undefined
        ? [{ title: p.page.content.article.title, path: pagePath(p.file) }]
        : [],
    );
    expect(notes).toContainEqual({ title: "Synthetic canvas", path: "/fabrics/canvas" });
    expect(notes).toHaveLength(9);
    expect(learn?.kind === "learn" && learn.fabrics).toEqual(notes);
  });

  it("lists the hub's sources on the sources page", () => {
    const sources = pages.find((p) => p.file === "sources.html")?.page;
    const content = sources?.kind === "content" ? sources.content : undefined;
    expect(content?.kind === "sources" && content.hubSources).toHaveLength(2);
  });

  it("gives about no count, and the makers page every maker with its models, from the export only (F-8)", () => {
    const about = pages.find((p) => p.file === "about.html")?.page;
    expect(about).toEqual({ kind: "content", content: { kind: "about" } });
    const makers = pages.find((p) => p.file === "sources/makers.html")?.page;
    expect(makers?.kind === "content" && makers.content.kind === "makers" && makers.content.makers).toEqual([
      { brand: "Example Maker", models: [{ name: "Example Pack 30L", slug: "example-pack-30l" }] },
      { brand: "Second Maker", models: [{ name: 'Test Bag <20L> & "Co"', slug: "test-bag-20l" }] },
    ]);
  });
});

describe("contentPages: a model made with a second maker (F-8)", () => {
  it("lists the model under both makers on the makers page, and keeps a brand with no model out", () => {
    const [first, second] = CATALOGUE.models;
    if (!first || !second) throw new Error("the fixture has two models");
    const models = [first, { ...second, collab: "Partner Maker" }];
    const pages = contentPages(loadContent(contentDir()), { models, listing: models });
    const page = pages.find((p) => p.file === "sources/makers.html")?.page;
    const makers = page?.kind === "content" && page.content.kind === "makers" ? page.content.makers : [];
    expect(makers).toEqual([
      { brand: "Example Maker", models: [{ name: "Example Pack 30L", slug: "example-pack-30l" }] },
      { brand: "Partner Maker", models: [{ name: 'Test Bag <20L> & "Co"', slug: "test-bag-20l" }] },
      { brand: "Second Maker", models: [{ name: 'Test Bag <20L> & "Co"', slug: "test-bag-20l" }] },
    ]);
  });
});

describe("withBags: the bags in each fabric, by maker (D115)", () => {
  type Models = (typeof CATALOGUE)["models"];
  /** With a written makers page only when a test gives nylon's its notes. */
  const articlesOf = (models: Models, notes?: string) => {
    const dir = contentDir();
    if (notes) {
      writeFileSync(
        join(dir, "articles", "nylon-makers.md"),
        `# By maker\n\nSynthetic\n\nThe lede [^source-one][^source-two].\n\n${notes}`,
      );
      const note = ARTICLE.replace("### A detail {#detail}", "## Nylon by maker {#house}");
      writeFileSync(join(dir, "articles", "nylon.md"), note);
    }
    const { articles } = loadContent(dir);
    const written = articles.filter(
      ({ sheet }) => sheet.parent === undefined || (notes && sheet.id === "nylon-makers"),
    );
    return new Map(withBags(written, models).map((article) => [article.sheet.id, article]));
  };
  /** Each heading as "# Maker", and each item or paragraph with its links as "[text](address)". */
  const lines = (blocks: readonly Block[] = []) => {
    const shown = (content: readonly Inline[]): string =>
      content
        .map((inline) =>
          inline.kind === "link" ? `[${inlineText(inline.content)}](${inline.href})` : inlineText([inline]),
        )
        .join("");
    return blocks.flatMap((block) =>
      blockInlines(block).map((content) => `${block.kind === "heading" ? "# " : ""}${shown(content)}`),
    );
  };
  const listed = (id: string, models: Models) => lines(articlesOf(models).get(id)?.bags);

  const [, laminate] = CATALOGUE.models;
  const [plain] = laminate?.builds ?? [];
  if (!laminate || !plain) throw new Error("the fixture's second model has a build");
  type Build = typeof plain;
  const { limited: _limited, discontinued: _discontinued, ...sold } = plain;
  const gone: Partial<Build> = {
    discontinued: {
      lastSeen: "2026-11-01",
      archived: "https://web.archive.org/web/20261101000000/https://example.com/",
    },
  };
  const shell = (style: string, family: string, fabric: Build["fabric"]) => ({
    fabric,
    shellFabrics: [{ style, family }],
  });
  const DUCK = shell("Example duck", "canvas", "canvas");
  const WAXED = shell("Example waxed canvas", "canvas", "canvas");
  const NYLON = shell("Example nylon", "nylon", "nylon");
  const GRAFLYTE = shell("ALUULA Graflyte", "ALUULA", "uhmwpe");
  const version = (name: string, main: Partial<Build>, more: Partial<Build> = {}): Build => ({
    ...sold,
    slug: name.toLowerCase().replaceAll(" ", "-"),
    name,
    shortName: name,
    ...main,
    ...more,
  });
  const bag = (name: string, builds: Build[], more: Partial<typeof laminate> = {}) => ({
    ...laminate,
    slug: name.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-"),
    name,
    builds,
    ...more,
  });

  it("lists a bag under its maker and its exact fabric, and opens the bag", () => {
    expect(listed("canvas", [bag("Pack", [version("Tan", DUCK)])])).toEqual([
      "# Second Maker",
      "Example duck: [Pack](/bags/pack).",
    ]);
  });

  it("puts each version under its own fabric, and opens it when it is one of several", () => {
    const pack = bag("Pack", [version("Tan", DUCK), version("Olive", WAXED), version("Black", NYLON)]);
    expect(listed("canvas", [pack])).toEqual([
      "# Second Maker",
      "Example duck: [Pack](/bags/pack#v-tan).",
      "Example waxed canvas: [Pack](/bags/pack#v-olive).",
    ]);
  });

  it("joins the sizes of a bag, and keeps a bag named without a size apart from them", () => {
    const duck = [version("Tan", DUCK)];
    const models = [bag("Pack 20L", duck), bag("Pack 8.5L", duck), bag("Pack", duck), bag("Pack Max 30L", duck)];
    expect(listed("canvas", models)[1]).toBe(
      "Example duck: [Pack](/bags/pack), Pack [20L](/bags/pack-20l) and [8.5L](/bags/pack-8-5l) and [Pack Max 30L](/bags/pack-max-30l).",
    );
  });

  it("names the bag in full on a link that shows only its size", () => {
    const duck = [version("Tan", DUCK)];
    const [, list] =
      articlesOf([bag("Pack 20L", duck), bag("Pack 30L", duck), bag("Sling 5L", duck)]).get("canvas")?.bags ?? [];
    const links = list
      ? blockInlines(list)
          .flat()
          .filter((inline) => inline.kind === "link")
      : [];
    expect(links.map(({ content, label }) => [inlineText(content), label])).toEqual([
      ["20L", "Pack 20L"],
      ["30L", "Pack 30L"],
      ["Sling 5L", undefined],
    ]);
  });

  it("says a status that is true of every version in the row, without naming them", () => {
    const own = [version("Tan", DUCK, { limited: true, ...gone }), version("Black", NYLON)];
    expect(listed("canvas", [bag("Pack", own)])[1]).toBe(
      "Example duck: [Pack](/bags/pack#v-tan) (limited edition, discontinued).",
    );
    const both = [version("Tan", DUCK, gone), version("Olive", DUCK, gone)];
    expect(listed("canvas", [bag("Pack", both)])[1]).toBe("Example duck: [Pack](/bags/pack) (discontinued).");
  });

  it("names the versions a status is true of when others share the fabric, and opens the bag", () => {
    const builds = [version("Tan", DUCK, { limited: true }), version("Olive", DUCK), version("Grey", DUCK, gone)];
    expect(listed("canvas", [bag("Pack", builds)])[1]).toBe(
      "Example duck: [Pack](/bags/pack) (Tan, limited edition; Grey, discontinued).",
    );
  });

  it("leaves out a version with the fabric on its base or as a second fabric only", () => {
    const [canvas] = DUCK.shellFabrics;
    const parts = version("Black", NYLON, { baseFabric: canvas, secondaryFabrics: canvas && [canvas] });
    expect(listed("canvas", [bag("Pack", [parts])])).toEqual([]);
  });

  it("lists a fabric sold as two under both", () => {
    const both = version("Mixed", DUCK, { fabric: "polyester", alsoFabrics: ["canvas"] });
    const rows = ["# Second Maker", "Example duck: [Pack](/bags/pack)."];
    expect(listed("canvas", [bag("Pack", [both])])).toEqual(rows);
    expect(lines(articlesOf([bag("Pack", [both])]).get("polyester-makers")?.blocks)).toEqual(rows);
  });

  it("orders makers A to Z whatever their capitals, and bags as on /bags, with a second maker's bag under both", () => {
    const duck = [version("Tan", DUCK)];
    const models = [
      bag("Zip Sling", duck, { brand: "ALPAKA", category: "sling" }),
      bag("Tall Pack", duck, { brand: "ALPAKA", category: "backpack" }),
      bag("Day Pack", duck, { brand: "Able Carry", category: "backpack", collab: "tomtoc" }),
    ];
    expect(listed("canvas", models)).toEqual([
      "# Able Carry",
      "Example duck: [Day Pack](/bags/day-pack).",
      "# ALPAKA",
      "Example duck: [Tall Pack](/bags/tall-pack) and [Zip Sling](/bags/zip-sling).",
      "# tomtoc",
      "Example duck: [Day Pack](/bags/day-pack).",
    ]);
    const page = contentPages(loadContent(contentDir()), { models, listing: models }).find(
      (p) => p.file === "sources/makers.html",
    )?.page;
    expect(
      page?.kind === "content" &&
        page.content.kind === "makers" &&
        page.content.makers.map(({ brand, models: bags }) => [brand, bags.map(({ name }) => name)]),
    ).toEqual([
      ["Able Carry", ["Day Pack"]],
      ["ALPAKA", ["Tall Pack", "Zip Sling"]],
      ["tomtoc", ["Day Pack"]],
    ]);
  });

  it("lists a Graflyte bag on the Graflyte and UHMWPE notes, and nothing on a note whose fabric no live bag has", () => {
    // A model with no listed version has nothing in the fabric, so it is not live there (ADR-0056).
    const models = [bag("Pack", [version("Tan", GRAFLYTE)]), bag("No Version", [])];
    const rows = ["# Second Maker", "ALUULA Graflyte: [Pack](/bags/pack)."];
    expect(listed("graflyte", models)).toEqual(rows);
    expect(listed("uhmwpe", models)).toEqual(rows);
    for (const id of ["dcf", "canvas", "nylon", "nylon-makers", "compare", "index"]) {
      expect(articlesOf(models).get(id)?.bags, id).toBeUndefined();
    }
    const dcf = bag("Pack", [version("Tan", shell("5.0 oz Dyneema Composite Fabric", "Dyneema Composite", "uhmwpe"))]);
    expect(listed("dcf", [dcf])).toEqual(["# Second Maker", "5.0 oz Dyneema Composite Fabric: [Pack](/bags/pack)."]);
  });

  const NOTES = [
    "## Second Maker {#second}",
    "",
    "**Example nylons:** a family.",
    "",
    "- **Example nylon:** a crinkled weave *(maker claim)*.",
    "",
    "A closing note.",
    "",
  ].join("\n");

  it("puts nylon's bags under its written notes, and lists each maker's page section on the note's own heading", () => {
    const other = version("Olive", shell("Second nylon", "nylon", "nylon"));
    const models = [
      bag("Pack", [version("Tan", NYLON, { limited: true }), other]),
      bag("Sling", [version("Tan", NYLON)], { brand: "Aer" }),
    ];
    const articles = articlesOf(models, NOTES);
    const page = articles.get("nylon-makers");
    expect(lines(page?.blocks)).toEqual([
      "# Aer",
      "Example nylon: [Sling](/bags/sling).",
      "# Second Maker",
      "Example nylons: a family.",
      "Example nylon: a crinkled weave (maker claim). Used on [Pack](/bags/pack#v-tan) (limited edition).",
      "Second nylon: [Pack](/bags/pack#v-olive).",
      "A closing note.",
    ]);
    // The written address stays, whatever the maker's own id would be.
    expect(page?.toc).toEqual([
      { id: "aer", text: "Aer" },
      { id: "second", text: "Second Maker" },
    ]);
    const note = articles.get("nylon");
    expect(note?.toc.map(({ id }) => id)).toEqual(["build", "house"]);
    expect(lines(note?.blocks).slice(-3)).toEqual([
      "# Nylon by maker",
      "What each maker uses, and on which bags: [Aer](/fabrics/nylon-makers#aer) and [Second Maker](/fabrics/nylon-makers#second).",
      "More text.",
    ]);
  });

  it("stops the build when a written nylon note is about a fabric or a maker no bag has", () => {
    const black = bag("Pack", [version("Black", shell("Renamed nylon", "nylon", "nylon"))]);
    expect(() => articlesOf([black], NOTES)).toThrow('no Second Maker bag has the fabric "Example nylon"');
    expect(() => articlesOf([{ ...black, brand: "Aer" }], NOTES)).toThrow("no bag from Second Maker");
  });

  it("stops the build when a maker's written notes are in two lists, which would leave one of them out of place", () => {
    const tan = bag("Pack", [version("Tan", NYLON)]);
    expect(() => articlesOf([tan], `${NOTES}\n- **Example nylon:** again.\n`)).toThrow("Second Maker has two lists");
  });

  it.each([
    ["x-pac", "X-Pac", shell("X-Pac VX21", "X-Pac", "x-pac")],
    ["ultra", "ULTRA", shell("ULTRA 200X", "ULTRA X", "uhmwpe")],
    ["polyester", "Polyester", shell("Example 600D", "polyester", "polyester")],
  ])("gives %s a page of its own for its bags, which its note links to by maker", (id, name, main) => {
    const models = [bag("Pack", [version("Tan", main)]), bag("Sling", [version("Tan", main)], { brand: "Aer" })];
    const articles = articlesOf(models);
    const note = articles.get(id);
    const page = articles.get(`${id}-makers`);
    expect(page).toMatchObject({
      title: `${name} by maker`,
      sheet: { path: `/fabrics/${id}-makers`, parent: `/fabrics/${id}` },
      prev: { path: `/fabrics/${id}` },
      toc: [
        { id: "aer", text: "Aer" },
        { id: "second-maker", text: "Second Maker" },
      ],
      sources: [],
    });
    const [style] = main.shellFabrics;
    expect(lines(page?.blocks)).toEqual([
      "# Aer",
      `${style?.style}: [Sling](/bags/sling).`,
      "# Second Maker",
      `${style?.style}: [Pack](/bags/pack).`,
    ]);
    expect(note?.bags).toBeUndefined();
    expect(note?.toc.at(-1)).toEqual({ id: "makers", text: `${name} by maker` });
    expect(lines(note?.blocks).slice(-2)).toEqual([
      `# ${name} by maker`,
      `What each maker uses, and on which bags: [Aer](/fabrics/${id}-makers#aer) and [Second Maker](/fabrics/${id}-makers#second-maker).`,
    ]);
  });
});

describe("crawlerFiles", () => {
  it("lists every page but the 404 page in sitemap.xml, at absolute URLs, and points robots.txt to it", () => {
    const files = crawlerFiles(["backpacks/uhmwpe.html", "bags/a-b.html", "fabrics/ultra.html", "404.html"]);
    expect(files.get("sitemap.xml")).toBe(
      [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        "<url><loc>https://carryjournal.com/backpacks/uhmwpe</loc></url>",
        "<url><loc>https://carryjournal.com/bags/a-b</loc></url>",
        "<url><loc>https://carryjournal.com/fabrics/ultra</loc></url>",
        "</urlset>",
        "",
      ].join("\n"),
    );
    expect(files.get("robots.txt")).toBe(
      `${CONTENT_SIGNALS_PREAMBLE}# These signals do not limit any licence this site grants: Carry Journal's own catalogue compilation and contributions are CC BY 4.0 (excluding third-party material, drawings and written content; see LICENSE-NOTICE.md in the source repository and https://creativecommons.org/licenses/by/4.0/).\n\nUser-agent: *\nContent-Signal: search=yes, ai-input=yes, ai-train=no\nAllow: /\n\nSitemap: https://carryjournal.com/sitemap.xml\n`,
    );
    expect(files.get("robots.txt")).not.toMatch(/disallow/i);
  });

  it("opens robots.txt with the Content Signals preamble, every line a comment, reserving rights under the EU directive", () => {
    const lines = CONTENT_SIGNALS_PREAMBLE.trimEnd().split("\n");
    expect(lines[0]).toBe("# As a condition of accessing this website, you agree to");
    for (const line of lines) expect(line === "" || line.startsWith("# ")).toBe(true);
    expect(CONTENT_SIGNALS_PREAMBLE).toContain(
      "# ANY RESTRICTIONS EXPRESSED VIA CONTENT SIGNALS ARE EXPRESS\n# RESERVATIONS OF RIGHTS UNDER ARTICLE 4 OF THE EUROPEAN\n# UNION DIRECTIVE 2019/790",
    );
  });

  it("adds lastmod to exactly the pages given a date", () => {
    const files = crawlerFiles(
      ["backpacks/uhmwpe.html", "bags/a-b.html", "fabrics/ultra.html", "404.html"],
      new Map([
        ["backpacks/uhmwpe.html", "2000-01-02"],
        ["fabrics/ultra.html", "2000-03-04"],
      ]),
    );
    expect(files.get("sitemap.xml")?.split("\n").slice(2, -2)).toEqual([
      "<url><loc>https://carryjournal.com/backpacks/uhmwpe</loc><lastmod>2000-01-02</lastmod></url>",
      "<url><loc>https://carryjournal.com/bags/a-b</loc></url>",
      "<url><loc>https://carryjournal.com/fabrics/ultra</loc><lastmod>2000-03-04</lastmod></url>",
    ]);
  });

  it("refuses a lastmod that is not an ISO date", () => {
    for (const bad of ["23 Oct 2026", "2026-02-31", "2026-10-23<x>"]) {
      expect(() => crawlerFiles(["about.html"], new Map([["about.html", bad]])), bad).toThrow(/ISO date/);
    }
  });

  it("refuses a file that is not a page", () => {
    expect(() => crawlerFiles(["a/b/c.html"])).toThrow(/page/);
  });

  it("writes .well-known/security.txt (RFC 9116) with its fields in order, both contacts in order of preference and the fixed Expires date", () => {
    expect(crawlerFiles(["backpacks/uhmwpe.html"]).get(".well-known/security.txt")).toBe(
      [
        "Contact: https://github.com/anishbenji/carry-index/security/advisories/new",
        "Contact: mailto:hello@carryjournal.com",
        `Expires: ${SECURITY_TXT_EXPIRES}`,
        "Preferred-Languages: en",
        "Canonical: https://carryjournal.com/.well-known/security.txt",
        "Policy: https://github.com/anishbenji/carry-index/blob/main/SECURITY.md",
        "",
      ].join("\n"),
    );
  });

  it("dates Expires as an RFC 3339 UTC time, so the build is the same on every run", () => {
    expect(SECURITY_TXT_EXPIRES).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    expect(new Date(SECURITY_TXT_EXPIRES).toISOString()).toBe(SECURITY_TXT_EXPIRES.replace("Z", ".000Z"));
  });

  it("keeps Expires at least 60 days ahead and under a year (RFC 9116 section 2.5.5): move it forward when this fails", () => {
    const daysLeft = (Date.parse(SECURITY_TXT_EXPIRES) - Date.now()) / 86_400_000;
    expect(daysLeft).toBeGreaterThanOrEqual(60);
    expect(daysLeft).toBeLessThan(366);
  });

  it("stops the build once fewer than 60 days remain before Expires, so the daily rebuild never ships a stale security.txt", () => {
    const expires = Date.parse(SECURITY_TXT_EXPIRES);
    const day = 86_400_000;
    for (const now of [
      expires - 60 * day + 1,
      expires - day,
      expires,
      expires + 365 * day,
      new Date(expires),
      Number.NaN,
    ]) {
      expect(() => crawlerFiles(["backpacks/uhmwpe.html"], new Map(), now), String(now)).toThrow(
        /security\.txt.*SECURITY_TXT_EXPIRES/,
      );
    }
    for (const now of [expires - 60 * day, expires - 61 * day, new Date(expires - 61 * day)]) {
      expect(crawlerFiles(["backpacks/uhmwpe.html"], new Map(), now).get(".well-known/security.txt")).toContain(
        `Expires: ${SECURITY_TXT_EXPIRES}\n`,
      );
    }
  });

  it("writes the same bytes whatever the clock reads, as long as Expires is far enough ahead", () => {
    const expires = Date.parse(SECURITY_TXT_EXPIRES);
    const day = 86_400_000;
    expect(crawlerFiles(["backpacks/uhmwpe.html"], new Map(), expires - 61 * day)).toEqual(
      crawlerFiles(["backpacks/uhmwpe.html"], new Map(), expires - 300 * day),
    );
  });
});

describe("pageDates", () => {
  it("dates the UHMWPE listing from the section and each note from its research note, and no other page", () => {
    const note = noteFromMarkdown("/fabrics/example", NOTE);
    const article = articleFromMarkdown(sheet, ARTICLE, note);
    const hub = SHEETS[0];
    if (!hub) throw new Error("no hub sheet");
    const dates = pageDates(CATALOGUE, [{ ...article, sheet: hub, updated: "3 Feb 2000" }, article]);
    expect([...dates]).toEqual([
      ["backpacks/uhmwpe.html", CATALOGUE.section.updated],
      ["fabrics.html", "2000-02-03"],
      ["fabrics/ultra.html", "2000-01-01"],
    ]);
  });

  it("gives no listing date for an export without a section", () => {
    const stub = { models: [] } as unknown as typeof CATALOGUE;
    expect([...pageDates(stub, [])]).toEqual([]);
  });

  it("dates the listing alone in a build without notes", () => {
    expect([...pageDates(CATALOGUE, [])]).toEqual([["backpacks/uhmwpe.html", CATALOGUE.section.updated]]);
  });
});
