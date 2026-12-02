import { render } from "@solidjs/web";
import { describe, expect, it } from "vitest";
import { findCopyProblems, findProcessVoice, readerText } from "../../../packages/deploy/src/copy-voice.ts";
import { articleFromMarkdown, noteFromMarkdown } from "../build/notes.ts";
import { InlineContent, Markdown } from "../src/MarkdownView.tsx";
import { parseInline, parseMarkdown } from "../src/markdown.ts";
import { ContentPageView } from "../src/notes.tsx";

function renderHtml(view: () => unknown): string {
  const root = document.createElement("div");
  const dispose = render(() => view() as never, root);
  try {
    return `<!doctype html><html lang="en"><title>Example</title><body>${root.innerHTML}</body></html>`;
  } finally {
    dispose();
  }
}

/**
 * Expected-clean checks that cannot pass by accident: the page must read whole first (an unread page has no reader text
 * and no findings, so it would pass any exemption test).
 */
function expectVoiceClean(html: string): void {
  expect(readerText(html), "the page read whole").not.toBe("");
  expect(findProcessVoice(html)).toEqual([]);
}

function expectClean(html: string): void {
  expect(readerText(html), "the page read whole").not.toBe("");
  expect(findCopyProblems(html)).toEqual([]);
}

const SHEET = { id: "ultra", path: "/fabrics/ultra", label: "ULTRA" };
const ARTICLE = [
  "# Example",
  "",
  "A synthetic subtitle",
  "",
  "The lede [^1].",
  "",
  "## Details {#details}",
  "",
  "Clean copy [^1].",
  "",
].join("\n");

function noteWithSources(items: readonly string[]): string {
  return [
    "# Research notes: Example",
    "",
    "Page: `design/materials/v1/example.html` · written 23 Oct 2026 · sources opened 23 Oct 2026.",
    "",
    "Thanks to u/strandedvariable for the r/ManyBaggers series ([One](https://example.com/one)).",
    "",
    "## Sources",
    "",
    ...items.map((item, i) => `${i + 1}. ${item}`),
    "",
  ].join("\n");
}

describe("data-cite scope and emphasis (security-sol P2 + gate P2)", () => {
  it("preserves cite through em and strong in InlineContent for outbound links", () => {
    const html = renderHtml(() => (
      <p>
        <InlineContent
          content={parseInline(
            "*[I found no lighter bag](https://reviews.example.com/a)* and **[When I checked the zip](https://reviews.example.com/b)**",
          )}
          cite
        />
      </p>
    ));
    expect(html).toContain('<em><a href="https://reviews.example.com/a" data-cite="">I found no lighter bag</a></em>');
    expect(html).toContain(
      '<strong><a href="https://reviews.example.com/b" data-cite="">When I checked the zip</a></strong>',
    );
    expectVoiceClean(html);
  });

  it("exempts an italicized or bolded quoted title in a numbered Sources list from copy-voice", () => {
    const note = noteFromMarkdown(
      SHEET.path,
      noteWithSources([
        'Example Reviews — *["I found no lighter bag"](https://reviews.example.com/a)*',
        "Example Reviews — “*[I found no lighter bag](https://reviews.example.com/b)*”",
        'Example Reviews — **"[I found no lighter bag](https://reviews.example.com/c)"**',
      ]),
    );
    const article = articleFromMarkdown(SHEET, ARTICLE, note);
    const html = renderHtml(() => <ContentPageView page={{ kind: "article", article, sheets: [SHEET] }} />);
    expect(html).toContain('data-cite=""');
    expectVoiceClean(html);
  });

  it("scans an ordinary unquoted commentary link in a numbered Sources list with copy-voice", () => {
    const note = noteFromMarkdown(
      SHEET.path,
      noteWithSources([
        "[When I checked the care page](https://maker.example.com/care)",
        '[Example Reviews — "Quoted" when I checked](https://reviews.example.com/d)',
      ]),
    );
    const article = articleFromMarkdown(SHEET, ARTICLE, note);
    const html = renderHtml(() => <ContentPageView page={{ kind: "article", article, sheets: [SHEET] }} />);
    expect(html).not.toContain("data-cite");
    expect(findProcessVoice(html).map((f) => f.phrase)).toEqual(["When I checked", "when I checked"]);
  });
});

describe("the sources page", () => {
  it("lists the hub's sources straight under their heading, with no second line restating the numbering", () => {
    const root = document.createElement("div");
    const dispose = render(
      () => (
        <ContentPageView
          page={{
            kind: "sources",
            makers: [],
            hubTitle: "Example hub",
            hubSources: [[{ kind: "text", text: "Source one" }]],
            notes: [{ title: "Example hub", path: "/fabrics", sources: 1 }],
            thanks: [{ kind: "text", text: "Thanks to a synthetic author." }],
          }}
        />
      ),
      root,
    );
    try {
      const heading = [...root.querySelectorAll("h2")].find((h) => h.textContent === "Sources for Example hub");
      expect(heading?.nextElementSibling?.tagName).toBe("OL");
      expect(root.textContent).not.toMatch(/Numbered as that page cites them/);
      // The one line about where sources sit is the one over the notes' list.
      expect(root.textContent).toContain(
        "The main fabric notes page's sources are below. The other notes list their sources at the end.",
      );
      expect(root.textContent).not.toMatch(/\bthe hub's\b/);
    } finally {
      dispose();
    }
  });
});

describe("a table column marked {quoted}", () => {
  const TABLE = [
    "## Styles",
    "",
    "| Style (as Challenge writes it) {quoted} | g/m² |",
    "| --- | ---: |",
    "| Ultra200X | 155 |",
    "",
  ].join("\n");

  it("marks only that column's body cells data-quoted, so copy-check skips the maker's own spelling there", () => {
    const html = renderHtml(() => <Markdown blocks={parseMarkdown(TABLE)} />);
    const root = document.createElement("div");
    root.innerHTML = html;
    const body = [...root.querySelectorAll("tbody th, tbody td")];
    expect(body.map((cell) => cell.hasAttribute("data-quoted"))).toEqual([true, false]);
    const head = root.querySelector("thead th");
    expect(head?.textContent).toBe("Style (as Challenge writes it)");
    expect(head?.hasAttribute("data-quoted")).toBe(false);
    expectClean(html);
  });

  it("leaves the same spelling in an unmarked table to the check (refusal path)", () => {
    const html = renderHtml(() => <Markdown blocks={parseMarkdown(TABLE.replace(" {quoted}", ""))} />);
    expect(findCopyProblems(html).map((f) => f.rule)).toEqual(["idiom-ultra-run-together"]);
  });
});
