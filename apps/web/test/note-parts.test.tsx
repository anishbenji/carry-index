// #85: a fabric note's first paint lays out only the sections near the viewport. Each level-2 section is a `.part`,
// which the notes' sheet skips (`content-visibility: auto`) until it nears the viewport, with no box moving.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render } from "@solidjs/web";
import { afterEach, describe, expect, it } from "vitest";
import { Markdown } from "../src/MarkdownView.tsx";
import { parseMarkdown } from "../src/markdown.ts";

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
});

function mount(source: string): HTMLElement {
  const doc = document.implementation.createHTMLDocument("page");
  dispose = render(() => <Markdown blocks={parseMarkdown(source)} />, doc.body);
  return doc.body;
}

/** Each top-level node as `tag.class` or `tag`, and a part as its children's tags in brackets. */
function shape(root: HTMLElement): string[] {
  const tag = (el: Element) => el.tagName.toLowerCase();
  return [...root.children].map((el) =>
    el.classList.contains("part") ? `${tag(el)}.part[${[...el.children].map(tag).join(" ")}]` : tag(el),
  );
}

describe("Markdown sections", () => {
  it("puts each level-2 heading and the blocks up to the next one in a part, and leaves blocks before the first loose", () => {
    const root = mount(
      ["Intro.", "", "## One {#one}", "", "A.", "", "### Sub", "", "- x", "", "## Two {#two}", "", "> A note."].join(
        "\n",
      ),
    );
    expect(shape(root)).toEqual(["p", "section.part[h2 p h3 ul]", "section.part[h2 div]"]);
    expect(root.querySelector(".part > h2")?.id).toBe("one");
  });

  it("makes no part when there is no level-2 heading", () => {
    expect(shape(mount("### Only a sub\n\nText."))).toEqual(["h3", "p"]);
    expect(shape(mount(""))).toEqual([]);
  });

  it("keeps table caption IDs unique across parts", () => {
    const table = "| a |\n| --- |\n| 1 |";
    const root = mount(`## One {#one}\n\n${table}\n\n## Two {#two}\n\n${table}`);
    const ids = [...root.querySelectorAll("caption")].map((c) => c.id);
    expect(ids).toEqual(["tcap_1", "tcap_2"]);
    expect([...root.querySelectorAll(".table-wrap")].map((box) => box.getAttribute("aria-labelledby"))).toEqual(ids);
  });
});

/** The declarations of the notes' sheet rule whose selector is exactly `selector`, by property. */
function rule(css: string, selector: string): Map<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\>:]/g, "\\$&");
  const found = new RegExp(`(?:^|[}\\s])${escaped}\\s*\\{([^}]*)\\}`, "m").exec(css.replace(/\/\*[\s\S]*?\*\//g, ""));
  return new Map(
    (found?.[1] ?? "")
      .split(";")
      .map((d) => d.split(":").map((s) => s.trim()) as [string, string])
      .filter(([p]) => p),
  );
}

describe("the notes' sheet", () => {
  const css = readFileSync(resolve(process.cwd(), "src", "notes.css"), "utf8");

  it("skips a part until it nears the viewport, keeping its height once drawn and clipping as axe reads it", () => {
    const part = rule(css, ".part");
    expect(part.get("content-visibility")).toBe("auto");
    expect(part.get("contain-intrinsic-block-size")).toMatch(/^auto \d+px$/);
    expect(part.get("overflow")).toBe("hidden");
  });

  it("draws every part when printing", () => {
    const print = css.split("@media print {").slice(1).join("");
    expect(print).toMatch(/\.part\s*\{[^}]*content-visibility:\s*visible/);
  });
});
