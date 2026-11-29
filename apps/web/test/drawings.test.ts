// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cleanDrawing, compactDrawing, loadDrawings, relativePathData, viewBoxSize } from "../build/drawings.ts";
import { DRAWINGS, drawingFile, VIEWS } from "../src/drawings.ts";

const REPO = new URL("../../../", import.meta.url).pathname;

/** The drawing sets mapped when compaction was added (29 Nov 2026): each must shrink by more than 30 %. */
const COMPACTED_TODAY = new Set([
  "cicada",
  "cpp2",
  "ct15l",
  "ct15p",
  "ct21l",
  "ct21p",
  "ctb26",
  "dfly",
  "edx",
  "slite",
  "tp4",
  "wlh30",
]);

/**
 * The absolute points of SVG path data, one entry per command with its letter upper-cased: M, L and Q in absolute
 * or relative form (implicit repeats included), and Z, which returns to the subpath's start. Kept separate from the
 * build's converter so the two cannot share a mistake.
 */
function absolutePoints(d: string): Array<{ cmd: string; pts: number[] }> {
  const tokens = d.match(/[MLQZmlqz]|[-+]?(?:\d+\.?\d*|\.\d+)/g) ?? [];
  const out: Array<{ cmd: string; pts: number[] }> = [];
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  let cmd = "";
  let i = 0;
  while (i < tokens.length) {
    const token = tokens[i] ?? "";
    if (/[A-Za-z]/.test(token)) {
      cmd = token;
      i++;
      if (cmd === "Z" || cmd === "z") {
        out.push({ cmd: "Z", pts: [] });
        x = startX;
        y = startY;
        continue;
      }
    } else if (cmd === "M") cmd = "L";
    else if (cmd === "m") cmd = "l";
    const rel = cmd === cmd.toLowerCase();
    const count = cmd.toUpperCase() === "Q" ? 4 : 2;
    const args = tokens.slice(i, i + count).map(Number);
    i += count;
    const pts = args.map((v, k) => (rel ? v + (k % 2 === 0 ? x : y) : v));
    out.push({ cmd: cmd.toUpperCase(), pts });
    x = pts[count - 2] ?? x;
    y = pts[count - 1] ?? y;
    if (cmd === "M" || cmd === "m") {
      startX = x;
      startY = y;
    }
  }
  return out;
}

const pathData = (svg: string): string[] => [...svg.matchAll(/<path\b[^>]*\sd="([^"]*)"/g)].map((m) => m[1] ?? "");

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

  it("keeps a same-document reference however it is spelled", () => {
    for (const svg of [
      '<svg viewBox="0 0 1 1"><style>rect{fill:u\\72l(#p)}</style><rect/></svg>',
      '<svg viewBox="0 0 1 1"><rect fill="&#117;rl(#p)"/><use href="&#35;p"/></svg>',
    ]) {
      expect(cleanDrawing(svg), svg).toBe(svg);
    }
  });

  it("refuses a reference to another file hidden by a CSS escape or an XML character reference", () => {
    for (const bad of [
      '<svg viewBox="0 0 1 1"><style>rect{fill:u\\72l(https://x.test/a.svg#p)}</style><rect/></svg>',
      '<svg viewBox="0 0 1 1"><style>rect{fill:&#117;rl(https://x.test/a.svg#p)}</style><rect/></svg>',
      '<svg viewBox="0 0 1 1"><rect fill="&#117;rl(https://x.test/a.svg#p)"/></svg>',
      '<svg viewBox="0 0 1 1"><rect style="fill:\\75 rl(https://x.test/a.svg#p)"/></svg>',
      '<svg viewBox="0 0 1 1"><rect fill="url(&#104;ttps://x.test/a.svg#p)"/></svg>',
      '<svg viewBox="0 0 1 1"><use href="&#104;ttps://x.test/a.svg#p"/></svg>',
      '<svg viewBox="0 0 1 1"><use h&#114;ef="https://x.test/a.svg#p"/></svg>',
    ]) {
      expect(() => cleanDrawing(bad), bad).toThrow(/not a plain drawing: it references another file/);
    }
  });

  it("refuses a reference to another file that sits between CSS comment marks in the markup or in a CSS string", () => {
    for (const bad of [
      '<svg viewBox="0 0 1 1"><rect class="/*"/><use href="https://x.test/a.svg#p"/><rect class="*/"/></svg>',
      '<svg viewBox="0 0 1 1"><rect class="/*"/><use xlink:href="https://x.test/a.svg#p"/><rect class="*/"/></svg>',
      '<svg viewBox="0 0 1 1"><rect class="/*"/><rect fill="url(https://x.test/a.svg#p)"/><rect class="*/"/></svg>',
      '<svg viewBox="0 0 1 1"><style>a{fill:"/*"}rect{fill:url(https://x.test/a.svg#p)}b{fill:"*/"}</style></svg>',
      "<svg viewBox=\"0 0 1 1\"><rect style=\"--a:'/*';fill:u\\72l(https://x.test/a.svg#p);--b:'*/'\"/></svg>",
      "<svg viewBox=\"0 0 1 1\"><use href='https://x.test/a.svg#p'/></svg>",
      '<svg viewBox="0 0 1 1"><use href=https://x.test/a.svg#p /></svg>',
    ]) {
      expect(() => cleanDrawing(bad), bad).toThrow(/not a plain drawing: it references another file/);
    }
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
      '<svg viewBox="0 0 1 1"><svg:script>x()</svg:script></svg>',
    ]) {
      expect(() => cleanDrawing(bad), bad).toThrow(/drawing/);
    }
  });

  it("refuses SVG animation, which can change what the drawing shows after it is checked", () => {
    for (const bad of [
      '<svg viewBox="0 0 1 1"><rect><animate attributeName="x" to="5"/></rect></svg>',
      '<svg viewBox="0 0 1 1"><rect><set attributeName="fill" to="red"/></rect></svg>',
      '<svg viewBox="0 0 1 1"><rect><animateTransform attributeName="transform" type="scale"/></rect></svg>',
      '<svg viewBox="0 0 1 1"><rect><animateMotion path="M0 0L1 1"/></rect></svg>',
      '<svg viewBox="0 0 1 1"><rect><ANIMATE attributeName="x"/></rect></svg>',
      '<svg viewBox="0 0 1 1"><rect><svg:set attributeName="x"/></rect></svg>',
    ]) {
      expect(() => cleanDrawing(bad), bad).toThrow(/not a plain drawing: .*animation/);
    }
  });

  it("refuses a CSS @import in a <style>, however it is spelled", () => {
    for (const bad of [
      '<svg viewBox="0 0 1 1"><style>@import "other.css";</style></svg>',
      '<svg viewBox="0 0 1 1"><style type="text/css">@IMPORT url(other.css);</style></svg>',
      '<svg viewBox="0 0 1 1"><style><![CDATA[ @import "a.css"; ]]></style></svg>',
      '<svg viewBox="0 0 1 1"><style>&#64;import "other.css";</style></svg>',
      '<svg viewBox="0 0 1 1"><style>&#x40;import "other.css";</style></svg>',
      '<svg viewBox="0 0 1 1"><style>@\\69mport "other.css";</style></svg>',
      '<svg viewBox="0 0 1 1"><style>@im\\port "other.css";</style></svg>',
      '<svg viewBox="0 0 1 1"><svg:style>@import "other.css";</svg:style></svg>',
    ]) {
      expect(() => cleanDrawing(bad), bad).toThrow(/not a plain drawing: .*@import/);
    }
  });

  it("keeps a <style> that imports nothing", () => {
    const svg = '<svg viewBox="0 0 1 1"><style>.a{fill:#111}</style><path class="a" d="M0 0"/></svg>';
    expect(cleanDrawing(svg)).toBe(svg);
  });
});

describe("relativePathData", () => {
  it("rewrites moveto, its implicit lines, closepath, lineto and quadratic curves as relative commands", () => {
    expect(relativePathData("M10.0,20.0 15.5,20.0 15.5,25.0Z  M30.0,20.0 31.0,21.0Z")).toBe(
      "m10 20 5.5 0 0 5zm20 0 1 1z",
    );
    expect(relativePathData("M5.0,5.0 Q5.0,1.0 9.0,1.0 L20.0,1.0 Q24.0,1.0 24.0,5.0 Z")).toBe(
      "m5 5q0-4 4-4l11 0q4 0 4 4z",
    );
  });

  it("writes negative and fractional steps compactly, without losing a tenth", () => {
    expect(relativePathData("M100.5,100.5 100.0,99.9 99.4,100.0Z")).toBe("m100.5 100.5-.5-.6-.6.1z");
  });

  it("leaves path data it does not handle untouched", () => {
    for (const d of [
      "M0,0 C1,1 2,2 3,3",
      "M0,0 H10 V10 Z",
      "M0,0 A5,5 0 0 1 10,10",
      "m0,0 1,1z",
      "M0.25,0 1,1Z",
      "M1e2,0 1,1Z",
      "M0,0 1Z",
      "M0,0 Q1,1 2Z",
      "L1,1 2,2",
      "M0,0 1,1 Z3",
      "M0,0 #1,1",
      "",
    ]) {
      expect(relativePathData(d), d).toBe(d);
    }
  });

  it("leaves path data with a misplaced or doubled comma untouched", () => {
    for (const d of [
      "M0 0 L10,,10",
      ",M0 0 1 1Z",
      "M,0 0 1 1Z",
      "M0 0 L,1 1",
      "M0 0 1 1,Z",
      "M0 0 1 1 ,L2 2",
      "M0 0 1 1Z,",
      "M0 0 1 1 , , 2 2Z",
    ]) {
      expect(relativePathData(d), d).toBe(d);
    }
  });

  it("accepts one comma, with or without spaces, between two numbers", () => {
    expect(relativePathData("M0 , 0 1,1 2 ,2Z")).toBe("m0 0 1 1 1 1z");
  });

  it("keeps the original when the relative form would not be shorter", () => {
    expect(relativePathData("M100,100 0,0")).toBe("M100,100 0,0");
  });
});

describe("compactDrawing", () => {
  it("changes only the path data of every committed drawing, recovering each absolute point within 0.05", () => {
    for (const code of Object.values(DRAWINGS)) {
      for (const view of VIEWS) {
        const file = drawingFile(code, view);
        const before = cleanDrawing(readFileSync(`${REPO}${file}`, "utf8"));
        const after = compactDrawing(before);
        const strip = (svg: string) => svg.replace(/(<path\b[^>]*\sd=")[^"]*"/g, '$1"');
        expect(strip(after), file).toBe(strip(before));
        const [inputs, outputs] = [pathData(before), pathData(after)];
        expect(outputs.length, file).toBe(inputs.length);
        for (const [k, d] of inputs.entries()) {
          const want = absolutePoints(d);
          const got = absolutePoints(outputs[k] ?? "");
          expect(got.map((c) => c.cmd).join(""), file).toBe(want.map((c) => c.cmd).join(""));
          const worst = Math.max(
            0,
            ...want.flatMap((c, n) => c.pts.map((v, m) => Math.abs(v - (got[n]?.pts[m] ?? NaN)))),
          );
          expect(worst, `${file} path ${k}`).toBeLessThanOrEqual(0.05);
        }
        // Compaction never grows a file; a future drawing it cannot rewrite (curves, arcs, finer numbers) ships as is.
        expect(after.length, file).toBeLessThanOrEqual(before.length);
        if (COMPACTED_TODAY.has(code)) expect(after.length, file).toBeLessThan(before.length * 0.7);
      }
    }
  });

  it("still covers every drawing set it covered when compaction was added", () => {
    expect([...COMPACTED_TODAY].filter((code) => !Object.values(DRAWINGS).includes(code))).toEqual([]);
  });

  it("rewrites only a path's own d attribute, in either quote, never text inside another attribute", () => {
    const label = `aria-label='Example: d="M0.0 0.0 L10.0 10.0"'`;
    expect(compactDrawing(`<svg><path ${label} d="M1.0,1.0 2.0,2.0Z"/></svg>`)).toBe(
      `<svg><path ${label} d="m1 1 1 1z"/></svg>`,
    );
    expect(compactDrawing(`<svg><path d='M1.0,1.0 2.0,2.0Z' data-d="M1.0,1.0 2.0,2.0Z"/></svg>`)).toBe(
      `<svg><path d='m1 1 1 1z' data-d="M1.0,1.0 2.0,2.0Z"/></svg>`,
    );
    expect(compactDrawing(`<svg><path title="a > b" d="M1.0,1.0 2.0,2.0Z"></path></svg>`)).toBe(
      `<svg><path title="a > b" d="m1 1 1 1z"></path></svg>`,
    );
    expect(compactDrawing(`<svg><rect d="M1.0,1.0 2.0,2.0Z"/></svg>`)).toBe(`<svg><rect d="M1.0,1.0 2.0,2.0Z"/></svg>`);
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
    const { sets, files } = loadDrawings(REPO);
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
      expect(text, name).toBe(compactDrawing(cleanDrawing(readFileSync(`${REPO}${name}`, "utf8"))));
    }
  });
});
