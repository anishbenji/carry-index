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
      "> quote",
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
