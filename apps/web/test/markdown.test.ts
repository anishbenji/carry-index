import { describe, expect, it } from "vitest";
import type { Block } from "../src/markdown.ts";
import { parseInline, parseMarkdown } from "../src/markdown.ts";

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
    expect(parseInline('<script>x</script> & "q"')).toEqual([{ kind: "text", text: '<script>x</script> & "q"' }]);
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
    ["a path", "!figure figures/a | Alt | Caption", /line 2: figure "figures\/a" is not a base name/],
    ["a parent path", "!figure ../a | Alt | Caption", /line 2: figure "\.\.\/a" is not a base name/],
    ["a URL", "!figure https://a.example/a.svg | Alt | Caption", /line 2: figure "https:\/\/a\.example\/a\.svg"/],
    ["a file extension", "!figure a.svg | Alt | Caption", /line 2: figure "a\.svg" is not a base name/],
    ["upper case", "!figure A | Alt | Caption", /line 2: figure "A" is not a base name/],
    ["no name", "!figure | Alt | Caption", /line 2: figure "" is not a base name/],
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
