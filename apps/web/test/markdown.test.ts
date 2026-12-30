import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Block } from "../src/markdown.ts";
import { curlyQuotes, parseInline, parseMarkdown } from "../src/markdown.ts";

describe("parseMarkdown", () => {
  it("reads headings, paragraphs joined across lines, and both kinds of list", () => {
    const blocks = parseMarkdown(
      ["# Title", "", "First line", "second line.", "", "## Part", "- one", "- two", "", "1. a", "2. b", ""].join("\n"),
    );
    expect(blocks).toEqual([
      { kind: "heading", level: 1, content: [{ kind: "text", text: "Title" }] },
      { kind: "paragraph", content: [{ kind: "text", text: "First line second line." }] },
      { kind: "heading", level: 2, content: [{ kind: "text", text: "Part" }] },
      {
        kind: "list",
        ordered: false,
        start: 1,
        items: [[{ kind: "text", text: "one" }], [{ kind: "text", text: "two" }]],
      },
      { kind: "list", ordered: true, start: 1, items: [[{ kind: "text", text: "a" }], [{ kind: "text", text: "b" }]] },
    ]);
  });

  it("keeps an ordered list's first number and ends a list at a blank line or heading", () => {
    const blocks = parseMarkdown("3. c\n4. d\n# H\n- x\n\ntext");
    expect(blocks.map((b: Block) => b.kind)).toEqual(["list", "heading", "list", "paragraph"]);
    expect(blocks[0]).toMatchObject({ ordered: true, start: 3 });
  });

  it("joins a lazy continuation line to the list item above it", () => {
    expect(parseMarkdown("- one\ncontinued")).toEqual([
      { kind: "list", ordered: false, start: 1, items: [[{ kind: "text", text: "one continued" }]] },
    ]);
  });

  it("refuses an ordered list whose numbers skip, so a numbered source list never renders misnumbered", () => {
    expect(() => parseMarkdown("1. a\n3. b")).toThrow(/number 3.*expected 2/);
  });

  it("refuses a new list kind without a blank line between", () => {
    expect(() => parseMarkdown("- a\n1. b")).toThrow(/list/);
  });

  it("refuses every block construct it does not render, rather than showing it as text", () => {
    for (const source of [
      "| a | b |",
      ">> nested quote",
      "```",
      "    indented code",
      "<div>x</div>",
      "***",
      "![alt](https://a.example/i.png)",
      "+ item",
      "* item",
    ]) {
      expect(() => parseMarkdown(source), source).toThrow(/unsupported/);
    }
  });

  it("refuses a heading deeper than h6 or without a space", () => {
    expect(() => parseMarkdown("####### seven")).toThrow(/unsupported/);
    expect(() => parseMarkdown("#nospace")).toThrow(/unsupported/);
  });
});

describe("parseInline", () => {
  it("reads links, code spans, emphasis and strong emphasis", () => {
    expect(parseInline("See [the *page*](https://a.example/x) and `code` or **bold** and _it_.")).toEqual([
      { kind: "text", text: "See " },
      {
        kind: "link",
        href: "https://a.example/x",
        content: [
          { kind: "text", text: "the " },
          { kind: "em", content: [{ kind: "text", text: "page" }] },
        ],
      },
      { kind: "text", text: " and " },
      { kind: "code", text: "code" },
      { kind: "text", text: " or " },
      { kind: "strong", content: [{ kind: "text", text: "bold" }] },
      { kind: "text", text: " and " },
      { kind: "em", content: [{ kind: "text", text: "it" }] },
      { kind: "text", text: "." },
    ]);
  });

  it("keeps balanced parentheses inside a link target", () => {
    expect(parseInline("[Spinning](https://en.wikipedia.org/wiki/Spinning_(polymers)) after")).toEqual([
      {
        kind: "link",
        href: "https://en.wikipedia.org/wiki/Spinning_(polymers)",
        content: [{ kind: "text", text: "Spinning" }],
      },
      { kind: "text", text: " after" },
    ]);
  });

  it("allows relative links", () => {
    for (const href of ["/fabrics/ultra", "ultra", "./ultra", "../x", "#sources"]) {
      expect(parseInline(`[x](${href})`)).toEqual([{ kind: "link", href, content: [{ kind: "text", text: "x" }] }]);
    }
  });

  it("refuses a link with any scheme but https:, however it is written", () => {
    for (const href of [
      "http://a.example/",
      "javascript:alert(1)",
      "JavaScript:alert(1)",
      " javascript:x",
      "java\tscript:x",
      "mailto:someone",
      "data:text/html,x",
      "//a.example/",
      "HTTPS://a.example/",
    ]) {
      expect(() => parseInline(`[x](${href})`), href).toThrow(/link/);
    }
  });

  it("leaves underscores inside a word and lone markers as text", () => {
    expect(parseInline("snake_case_name and 2 * 3 and a ` alone")).toEqual([
      { kind: "text", text: "snake_case_name and 2 * 3 and a ` alone" },
    ]);
  });

  it("keeps markup characters as text for the renderer to escape", () => {
    expect(parseInline('<script>x</script> & "q"')).toEqual([{ kind: "text", text: "<script>x</script> & “q”" }]);
  });

  it("sets straight quotes and apostrophes curly, as S-5 asks of the build", () => {
    expect(parseInline(`how it's woven, EVERGOODS' nylon and "Ultra-PE" ("400d")`)).toEqual([
      { kind: "text", text: "how it’s woven, EVERGOODS’ nylon and “Ultra-PE” (“400d”)" },
    ]);
    expect(parseInline(`*X-Pac*'s face, "*[A title](https://a.example/)*", 'up to 10%'`)).toEqual([
      { kind: "em", content: [{ kind: "text", text: "X-Pac" }] },
      { kind: "text", text: "’s face, “" },
      {
        kind: "em",
        content: [{ kind: "link", href: "https://a.example/", content: [{ kind: "text", text: "A title" }] }],
      },
      { kind: "text", text: "”, ‘up to 10%’" },
    ]);
  });

  it("sets plain data text curly the same way, with no Markdown read in it (curlyQuotes)", () => {
    expect(curlyQuotes(`It's Pack Hacker's "very big" bag, EVERGOODS' 'up to 10%' \\"x\\" *a*'s`)).toBe(
      "It’s Pack Hacker’s “very big” bag, EVERGOODS’ ‘up to 10%’ \\”x\\” *a*’s",
    );
  });

  it("leaves an escaped quote and a code span straight", () => {
    expect(parseInline(`\\"as typed\\" and \`it's\``)).toEqual([
      { kind: "text", text: '"as typed" and ' },
      { kind: "code", text: "it's" },
    ]);
  });

  it("refuses an image or an unclosed link", () => {
    expect(() => parseInline("![a](https://a.example/i.png)")).toThrow(/unsupported/);
    expect(() => parseInline("[a](https://a.example/")).toThrow(/link/);
  });
});

describe("parseMarkdown, article constructs", () => {
  it("reads a heading's {#id} as its anchor and refuses an id that is not lowercase kebab-case", () => {
    expect(parseMarkdown("## X and TX {#x-tx}")).toEqual([
      { kind: "heading", level: 2, id: "x-tx", content: [{ kind: "text", text: "X and TX" }] },
    ]);
    expect(() => parseMarkdown("## A {#Bad id}")).toThrow(/id/);
  });

  it("reads a pipe table with its alignment row and inline cells", () => {
    expect(parseMarkdown("| Style | g/m² |\n| --- | ---: |\n| **200X** | 155 [^3] |\n| a \\| b | 1 |")).toEqual([
      {
        kind: "table",
        align: ["left", "right"],
        head: [[{ kind: "text", text: "Style" }], [{ kind: "text", text: "g/m²" }]],
        rows: [
          [
            [{ kind: "strong", content: [{ kind: "text", text: "200X" }] }],
            [
              { kind: "text", text: "155 " },
              { kind: "refs", numbers: [3] },
            ],
          ],
          [[{ kind: "text", text: "a | b" }], [{ kind: "text", text: "1" }]],
        ],
      },
    ]);
  });

  it("reads a header cell ending {quoted} as a quoted column, and drops the mark from the header", () => {
    expect(
      parseMarkdown("| Style (as Challenge writes it) {quoted} | g/m² |\n| --- | ---: |\n| Ultra200X | 155 |"),
    ).toEqual([
      {
        kind: "table",
        align: ["left", "right"],
        head: [[{ kind: "text", text: "Style (as Challenge writes it)" }], [{ kind: "text", text: "g/m²" }]],
        rows: [[[{ kind: "text", text: "Ultra200X" }], [{ kind: "text", text: "155" }]]],
        quoted: [true, false],
      },
    ]);
  });

  it("reads {quoted} only as a whole closing mark after white space", () => {
    const [glued] = parseMarkdown("| Style{quoted} | b |\n| --- | --- |\n| x | y |");
    expect(glued).toMatchObject({ head: [[{ kind: "text", text: "Style{quoted}" }], [{ kind: "text", text: "b" }]] });
    expect(glued).not.toHaveProperty("quoted");
    const [inner] = parseMarkdown("| a {quoted} b | c |\n| --- | --- |\n| x | y |");
    expect(inner).not.toHaveProperty("quoted");
  });

  it("refuses a table row with the wrong number of cells, or a table without its alignment row", () => {
    expect(() => parseMarkdown("| a | b |\n| --- | --- |\n| 1 |")).toThrow(/cells/);
    expect(() => parseMarkdown("| a | b |\n| 1 | 2 |")).toThrow(/alignment/);
  });

  it("reads a block quote, joining its lines into one paragraph", () => {
    expect(parseMarkdown("> **Note** first\n> second")).toEqual([
      {
        kind: "quote",
        content: [
          { kind: "strong", content: [{ kind: "text", text: "Note" }] },
          { kind: "text", text: " first second" },
        ],
      },
    ]);
  });
});

describe("parseInline, article constructs", () => {
  it("reads adjacent source references as one group", () => {
    expect(parseInline("a [^3][^15] b [^2]")).toEqual([
      { kind: "text", text: "a " },
      { kind: "refs", numbers: [3, 15] },
      { kind: "text", text: " b " },
      { kind: "refs", numbers: [2] },
    ]);
  });

  it("refuses a reference that is not a positive number", () => {
    for (const ref of ["[^0]", "[^x]", "[^]"]) expect(() => parseInline(ref), ref).toThrow(/reference/);
  });

  it("reads a backslash before punctuation as that character, so escaped markers stay text", () => {
    expect(parseInline("\\*not em\\* and \\[x\\] and \\_y\\_ and a\\b")).toEqual([
      { kind: "text", text: "*not em* and [x] and _y_ and a\\b" },
    ]);
  });
});

describe("parseInline, link targets a browser could resolve off the site (security review P2)", () => {
  it("refuses a backslash, whitespace or control character anywhere in a target", () => {
    const targets = [
      "/\\attacker.example",
      "/\\/attacker.example",
      "/\r/attacker.example",
      "/\n/attacker.example",
      "/x\u0000y",
      "/x\u001fy",
      "/x\u007fy",
      "https://a.example/\\x",
      "https://a.example/\u000bx",
    ];
    for (const href of targets) expect(() => parseInline(`[x](${href})`), JSON.stringify(href)).toThrow(/link/);
  });

  it("refuses an https: target without a host", () => {
    for (const href of ["https://", "https:///path"]) expect(() => parseInline(`[x](${href})`), href).toThrow(/link/);
  });

  it("keeps a relative target on the site's own origin", () => {
    for (const href of ["/fabrics/ultra#build", "#src-3", "glossary", "../x"]) {
      expect(parseInline(`[x](${href})`)).toEqual([{ kind: "link", href, content: [{ kind: "text", text: "x" }] }]);
    }
  });
});

describe("figures", () => {
  it("reads a figure line: a file's base name, alternative text, a caption and an optional note", () => {
    const blocks = parseMarkdown(
      [
        "## Built {#built}",
        "",
        "!figure layers-1 | Exploded view of a synthetic laminate | Synthetic laminate · two layers | Not to scale",
        "",
        "Text.",
      ].join("\n"),
    );
    expect(blocks[1]).toEqual({
      kind: "figures",
      items: [
        {
          line: 3,
          name: "layers-1",
          alt: "Exploded view of a synthetic laminate",
          caption: "Synthetic laminate · two layers",
          note: "Not to scale",
        },
      ],
    });
    expect(parseMarkdown("!figure a | Alt | Caption")).toEqual([
      { kind: "figures", items: [{ line: 1, name: "a", alt: "Alt", caption: "Caption" }] },
    ]);
  });

  it("puts consecutive figure lines in one row; a blank line or any other line ends the row", () => {
    const blocks = parseMarkdown(
      ["!figure a | A | Ca", "!figure b | B | Cb", "", "!figure c | C | Cc", "Text after."].join("\n"),
    );
    expect(blocks.map((b) => b.kind)).toEqual(["figures", "figures", "paragraph"]);
    expect(blocks[0]).toMatchObject({
      items: [
        { line: 1, name: "a" },
        { line: 2, name: "b" },
      ],
    });
    expect(blocks[1]).toMatchObject({ items: [{ line: 4, name: "c" }] });
  });

  it("ends a paragraph or list at a figure line", () => {
    expect(parseMarkdown("Text\n!figure a | A | C").map((b) => b.kind)).toEqual(["paragraph", "figures"]);
    expect(parseMarkdown("- item\n!figure a | A | C").map((b) => b.kind)).toEqual(["list", "figures"]);
  });

  it("keeps alternative text and captions as plain text, never markup", () => {
    expect(parseMarkdown("!figure a | A *b* <i> | [c](https://a.example)")).toEqual([
      { kind: "figures", items: [{ line: 1, name: "a", alt: "A *b* <i>", caption: "[c](https://a.example)" }] },
    ]);
  });

  it.each([
    ["a path", "!figure figures/a | Alt | Caption", /line 2: a figure name of 9 characters is not a base name/],
    ["a parent path", "!figure ../a | Alt | Caption", /line 2: a figure name of 4 characters is not a base name/],
    [
      "a URL",
      "!figure https://a.example/a.svg | Alt | Caption",
      /line 2: a figure name of 23 characters is not a base name/,
    ],
    ["a file extension", "!figure a.svg | Alt | Caption", /line 2: a figure name of 5 characters is not a base name/],
    ["upper case", "!figure A | Alt | Caption", /line 2: a figure name of 1 character is not a base name/],
    ["no name", "!figure | Alt | Caption", /line 2: a figure name of 0 characters is not a base name/],
    ["no alternative text", "!figure a | | Caption", /line 2: figure a has no alternative text/],
    ["no caption", "!figure a | Alt", /line 2: a figure is/],
    ["an empty caption", "!figure a | Alt |  ", /line 2: figure a has no caption/],
    ["an empty note", "!figure a | Alt | Caption | ", /line 2: figure a has an empty note/],
    ["a fifth field", "!figure a | Alt | Caption | Note | More", /line 2: a figure is/],
    ["nothing after the keyword", "!figure", /line 2: a figure is/],
    ["a misspelt keyword", "!Figure a | Alt | Caption", /line 2: unsupported construct/],
    ["a keyword run on", "!figures a | Alt | Caption", /line 2: unsupported construct/],
  ])("stops on %s, naming the line", (_case, line, error) => {
    expect(() => parseMarkdown(`Text.\n${line}`)).toThrow(error);
  });
});

describe("parseInline, the public URL rule for external links (35 r12, P1)", () => {
  const link = (href: string) => [{ kind: "link", href, content: [{ kind: "text", text: "x" }] }];

  it("keeps an https: link to a public host, with a path, in any host case", () => {
    for (const href of [
      "https://a.example/doc",
      "https://www.a.example",
      "https://Protolabs.com/x",
      "https://x.co.uk/",
    ]) {
      expect(parseInline(`[x](${href})`), href).toEqual(link(href));
    }
  });

  it.each([
    ["a signed query", "https://a.example/doc?X-Amz-Signature=deadbeef"],
    ["an empty query", "https://a.example/doc?"],
    ["a fragment", "https://a.example/doc#access_token=abc"],
    ["an empty fragment", "https://a.example/doc#"],
    ["credentials", "https://secret:@a.example/doc"],
    ["a user name", "https://user@example.com/doc"],
    ["a port", "https://a.example:8443/doc"],
    ["the default port", "https://a.example:443/doc"],
    ["an IPv4 literal", "https://127.0.0.1/doc"],
    ["an IPv4 literal in hex", "https://0x7f.0.0.1/doc"],
    ["an IPv6 literal", "https://[::1]/doc"],
    ["a bare host name", "https://intranet/doc"],
    ["localhost", "https://localhost/doc"],
    ["a .localhost name", "https://app.localhost/doc"],
    ["an .invalid name", "https://a.invalid/doc"],
    ["a .local name", "https://printer.local/doc"],
    ["a trailing dot", "https://a.example./doc"],
    ["a numeric top-level label", "https://a.123/doc"],
    ["a non-ASCII host", "https://exämple.com/doc"],
    ["a percent-encoded host", "https://%61.example/doc"],
    ["the Shopify visitor-preview host (35 r15, P1)", "https://shopifypreview.com/x"],
    ["a Shopify visitor-preview subdomain, its name the token", "https://abc123.shopifypreview.com/products/pack"],
    ["a Shopify visitor-preview subdomain in capitals", "https://ABC123.SHOPIFYPREVIEW.COM/products/pack"],
  ])("refuses %s", (_case, href) => {
    expect(() => parseInline(`[x](${href})`)).toThrow(/link/);
  });

  it("keeps one known setting on any site, in its exact case and form", () => {
    for (const href of [
      "https://www.youtube.com/watch?v=AbCdEfGhI_-",
      "https://youtube.com/watch?v=AbCdEfGhI_-",
      "https://m.youtube.com/watch?v=AbCdEfGhI_-",
      "https://WWW.YouTube.com/watch?v=AbCdEfGhI_-",
      "https://cdn.shopify.com/s/files/1/a.pdf?v=1700000000",
      "https://www.hyosungtextile.com/en/product/view?type=nylon",
      "https://www.gearpatrol.com/?p=123",
      "https://www.carryology.com/?p=4567",
      "https://www.heddels.com/?p=89",
      "https://www.testextextile.com/?p=1",
      "https://www.pointseast.com/?p=42",
      "https://a.example/watch?v=AbCdEfGhI_-",
      "https://a.example/products/pack?variant=55773160177956",
      "https://a.example/products/pack?country=US",
      "https://a.example/products/pack?size=2.5l",
      "https://www.peakdesign.com/products/pack?Size=20L&Color=Coyote+X-Pac%E2%84%A2",
    ]) {
      expect(parseInline(`[x](${href})`), href).toEqual(link(href));
    }
  });

  it.each([
    ["a wrong-case parameter name", "https://www.youtube.com/watch?V=AbCdEfGhI_-"],
    ["a wrong-case post id", "https://www.carryology.com/?P=4567"],
    ["a value of the wrong form", "https://www.youtube.com/watch?v=short"],
    ["a second parameter", "https://www.youtube.com/watch?v=AbCdEfGhI_-&t=10"],
    ["a listed parameter with another value", "https://www.hyosungtextile.com/en/product/view?type=polyester"],
    ["a listed host's other parameter", "https://www.gearpatrol.com/?s=t"],
    ["a tracking tag", "https://a.example/pack?utm_source=news"],
    ["an access token", "https://a.example/pack?token=1"],
    ["a repeated setting", "https://a.example/pack?variant=1&variant=1"],
    ["an empty query", "https://a.example/pack?"],
    ["a Peak Design size without its colour", "https://www.peakdesign.com/products/pack?Size=20L"],
    ["another setting on Peak Design's shop", "https://www.peakdesign.com/products/pack?variant=1"],
    ["a setting on Peak Design's bare host", "https://peakdesign.com/products/pack?Size=20L&Color=Black"],
    ["a setting on Peak Design's support host", "https://support.peakdesign.com/pack?p=1"],
    ["Peak Design's setting on another site", "https://a.example/pack?Size=20L&Color=Black"],
  ])("refuses %s", (_case, href) => {
    expect(() => parseInline(`[x](${href})`)).toThrow(/link/);
  });

  it("takes the same settings as the export's rule, which the data schema's photo address carries", () => {
    const file = join(import.meta.dirname, "../../../schema/carry-journal.schema.json");
    const schema = JSON.parse(readFileSync(file, "utf8"));
    const exportRule = new RegExp(schema.$defs.photoUrl.pattern);
    const values = [
      ...["AbCdEfGhI_-", "AbCdEfGhI_", "1700000000", "17000000001", "1", "0123456789012", "01234567890123456", "", "x"],
      ...["US", "us", "nylon", "polyester", "4l", "4L", "14in", "2.5l", "2.55l", "100l", "4", "standard", "large"],
      ...["Black", "20L", "20L&Color=Black", "20L&Color=Coyote+X-Pac%E2%84%A2", "20L&Color=Sage", "4l&size=4l", "4l&"],
    ];
    const settings = [
      "v",
      "V",
      "p",
      "variant",
      "country",
      "type",
      "size",
      "Size",
      "Color",
      "token",
      "utm_source",
    ].flatMap((name) => values.map((value) => `${name}=${value}`));
    const sites = ["a.example", "WWW.YouTube.com", "bellroy.com", "peakdesign.com", "WWW.PeakDesign.com"];
    const urls = [...sites, "support.peakdesign.com", "www-peakdesign.example.com"].flatMap((site) =>
      settings.map((setting) => `https://${site}/a/b?${setting}`),
    );
    const kept = urls.filter((url) => exportRule.test(url));
    const inNotes = urls.filter((url) => {
      try {
        return parseInline(`[x](${url})`).length > 0;
      } catch {
        return false;
      }
    });
    expect(inNotes).toEqual(kept);
    expect(kept.length).toBeGreaterThan(20);
    expect(kept.length).toBeLessThan(urls.length / 4);
  });

  it("refuses a query on a same-site link, and keeps a path with an anchor", () => {
    for (const href of ["/fabrics/ultra?token=secret", "ultra?x", "?a=1", "/fabrics?"]) {
      expect(() => parseInline(`[x](${href})`), href).toThrow(/link/);
    }
    expect(parseInline("[x](/fabrics/ultra#build)")).toEqual(link("/fabrics/ultra#build"));
  });
});

describe("parseMarkdown's messages never quote the text (35 r12, P1)", () => {
  const CANARY = "CJ-CANARY-r12";
  const messageOf = (run: () => unknown): string => {
    try {
      run();
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
    return "no error";
  };

  it.each([
    [
      "a bad link",
      `Text and [x](https://a.example/${CANARY}?token=1).`,
      /^markdown line 3: a link target of 39 characters/,
    ],
    ["an unclosed link", `Text [x](https://a.example/${CANARY}`, /^markdown line 3: a link target is not closed/],
    ["an image", `Text ![${CANARY}](https://a.example/i.png)`, /^markdown line 3: unsupported construct: an image/],
    ["a bad source reference", `Text [^${CANARY}]`, /^markdown line 3: a source reference is not a positive number/],
    ["a bad figure name", `!figure ${CANARY}/x | Alt | Caption`, /^markdown line 3: a figure name of 15 characters/],
    ["a misspelt figure", `!Figure ${CANARY} | Alt | Caption`, /^markdown line 3: unsupported construct$/],
    ["an unknown block", `<div>${CANARY}</div>`, /^markdown line 3: unsupported construct$/],
    ["a bad heading id", `## Title {#${CANARY}}`, /^markdown line 3: a heading id of 13 characters is not kebab-case$/],
    ["a link in a table cell", `| a |\n| --- |\n| [x](${CANARY}?q) |`, /^markdown line 5: a link target of 15/],
    ["a link in a list item", `- one\n- [x](${CANARY}?q)`, /^markdown line 4: a link target of 15/],
  ])("names only the line and the kind for %s", (_case, line, expected) => {
    const message = messageOf(() => parseMarkdown(`# Title\n\n${line}\n`));
    expect(message).toMatch(expected);
    expect(message).not.toContain(CANARY);
  });

  it("quotes no text from parseInline either", () => {
    for (const text of [`[x](${CANARY}?q)`, `![${CANARY}](x)`, `[^${CANARY}]`, `[x](https://a.example/${CANARY}`]) {
      const message = messageOf(() => parseInline(text));
      expect(message).toMatch(/^markdown: /);
      expect(message).not.toContain(CANARY);
    }
  });
});

describe("parseInline runs in linear time under the 1 MB cap (35 r12, P2)", () => {
  const timed = (text: string) => {
    const started = process.threadCpuUsage();
    const out = parseInline(text);
    const used = process.threadCpuUsage(started);
    return { out, ms: (used.user + used.system) / 1000 };
  };

  it("reads 400,000 unclosed link openers as text", () => {
    const text = "[a".repeat(400_000);
    const { out, ms } = timed(text);
    expect(out).toEqual([{ kind: "text", text }]);
    expect(ms).toBeLessThan(500);
  });

  it("reads 400,000 openers before one link without rescanning its label", () => {
    const head = "[a".repeat(400_000);
    const { out, ms } = timed(`${head}](x)`);
    expect(out).toEqual([
      { kind: "text", text: head.slice(0, -2) },
      { kind: "link", href: "x", content: [{ kind: "text", text: "a" }] },
    ]);
    expect(ms).toBeLessThan(500);
  });

  it("reads 200,000 adjacent source references as one group", () => {
    const { out, ms } = timed("[^1]".repeat(200_000));
    expect(out).toEqual([{ kind: "refs", numbers: new Array(200_000).fill(1) }]);
    expect(ms).toBeLessThan(500);
  });

  it("reads an underscore opener before a long snake_case run as text", () => {
    const text = ` _a${"_b".repeat(50_000)}`;
    const { out, ms } = timed(text);
    expect(out).toEqual([{ kind: "text", text }]);
    expect(ms).toBeLessThan(500);
  });

  it("reads 200,000 code spans", () => {
    const { out, ms } = timed("`a`a".repeat(100_000));
    expect(out).toEqual(
      Array.from({ length: 100_000 }, () => [
        { kind: "code", text: "a" },
        { kind: "text", text: "a" },
      ]).flat(),
    );
    expect(ms).toBeLessThan(500);
  });
});
