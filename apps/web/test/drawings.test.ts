// @vitest-environment node
import { describe, expect, it } from "vitest";
import { cleanDrawing, loadDrawings, viewBoxSize } from "../build/drawings.ts";
import { DRAWINGS, drawingFile } from "../src/drawings.ts";

describe("cleanDrawing", () => {
  it("drops the metadata element and its namespace, keeping the drawing", () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 20" xmlns:c2pa="http://c2pa.org/manifest">' +
      '<metadata><c2pa:manifest>AAAA</c2pa:manifest></metadata><path d="M0 0"/></svg>';
    expect(cleanDrawing(svg)).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 20"><path d="M0 0"/></svg>',
    );
  });

  it("keeps a reference within the drawing itself, such as a pattern fill", () => {
    const svg = '<svg viewBox="0 0 1 1"><pattern id="p"/><use href="#p"/><rect fill="url(#p)"/></svg>';
    expect(cleanDrawing(svg)).toBe(svg);
  });

  it("refuses anything that is not a plain drawing: a script, an event handler, embedded or linked content", () => {
    for (const bad of [
      "<p>not svg</p>",
      '<svg viewBox="0 0 1 1"><script>x()</script></svg>',
      '<svg viewBox="0 0 1 1" onload="x()"></svg>',
      '<svg viewBox="0 0 1 1"><foreignObject></foreignObject></svg>',
      '<svg viewBox="0 0 1 1"><image href="https://example.com/a.png"/></svg>',
      '<svg viewBox="0 0 1 1"><use href="other.svg#a"/></svg>',
      '<svg viewBox="0 0 1 1"><rect style="fill:url(other.svg#p)"/></svg>',
    ]) {
      expect(() => cleanDrawing(bad), bad).toThrow(/drawing/);
    }
  });
});

describe("viewBoxSize", () => {
  it("reads the width and height of the root viewBox", () => {
    expect(viewBoxSize('<svg xmlns="http://www.w3.org/2000/svg" viewBox="78 140 720 1012.5">')).toEqual({
      width: 720,
      height: 1012.5,
    });
  });

  it("throws when there is no viewBox", () => {
    expect(() => viewBoxSize("<svg>")).toThrow(/viewBox/);
  });
});

describe("loadDrawings", () => {
  it("loads the front and side views of every mapped bag from the repository, cleaned, with their sizes", () => {
    const repo = new URL("../../../", import.meta.url).pathname;
    const { sets, files } = loadDrawings(repo);
    expect(new Set(Object.keys(sets))).toEqual(new Set(Object.keys(DRAWINGS)));
    for (const [slug, code] of Object.entries(DRAWINGS)) {
      const set = sets[slug];
      expect(set?.front.src).toBe(`/${drawingFile(code, "front")}`);
      expect(set?.side.src).toBe(`/${drawingFile(code, "side")}`);
      expect(set?.front.width).toBeGreaterThan(0);
    }
    expect(files.size).toBe(Object.keys(DRAWINGS).length * 2);
    for (const [name, text] of files) {
      expect(name).toMatch(/^drawings\/[a-z0-9-]+\/sketch\/[a-z0-9-]+\.svg$/);
      expect(text.startsWith("<svg")).toBe(true);
      expect(text).not.toMatch(/<metadata|c2pa/);
    }
  });
});
