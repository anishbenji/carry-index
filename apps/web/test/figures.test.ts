// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cleanFigure, shortLines } from "../build/drawings.ts";
import { loadContent } from "../build/notes.ts";

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
describe("the committed figures", () => {
  const dir = new URL("../../../content/materials/", import.meta.url).pathname;
  const committed = readdirSync(join(dir, "figures")).sort(byCodeUnit);
  const loaded = loadContent(dir);
  const placed = loaded.articles.flatMap((a) =>
    a.blocks.flatMap((b) => (b.kind === "figures" ? b.items.map((f) => ({ sheet: a.sheet.id, f })) : [])),
  );

  // Held back: including these six pushed /fabrics to 14,137 B against its 14 kB edge budget.
  const held = ["index-1.svg", "index-2.svg", "index-3.svg", "index-4.svg", "index-5.svg", "index-6.svg"];

  it("are all SVG files, each placed in exactly one article but the held-back six, passing the cleaner with a title", () => {
    expect(committed.every((name) => name.endsWith(".svg"))).toBe(true);
    expect(placed.map((p) => `${p.f.name}.svg`).sort(byCodeUnit)).toEqual(
      committed.filter((name) => !held.includes(name)),
    );
    for (const name of held) expect(committed).toContain(name);
    const shippedNames = [...loaded.figures.keys()];
    expect(shippedNames.sort(byCodeUnit)).toEqual(
      placed.map((p) => `fabrics/figures/${p.f.name}.svg`).sort(byCodeUnit),
    );
    for (const name of committed.filter((n) => !held.includes(n))) {
      const shipped = loaded.figures.get(`fabrics/figures/${name}`);
      expect(shipped, name).toBe(shortLines(readFileSync(join(dir, "figures", name), "utf8")));
      expect(shipped, name).toMatch(/^<svg [^>]*><title>[^<]+<\/title>/);
    }
  });

  it("all pass the cleaner with a title and a size, held back or not", () => {
    for (const name of committed) {
      const { text, width, height } = cleanFigure(readFileSync(join(dir, "figures", name), "utf8"));
      expect(text, name).toMatch(/^<svg [^>]*><title>[^<]+<\/title>/);
      expect(text, name).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" /);
      expect(width * height, name).toBeGreaterThan(0);
    }
  });

  it("never name the internal project in a title, alternative text or caption", () => {
    for (const name of committed)
      expect(readFileSync(join(dir, "figures", name), "utf8"), name).not.toMatch(/carry\s*index/i);
    for (const { f } of placed) expect(`${f.alt} ${f.caption} ${f.note ?? ""}`).not.toMatch(/carry\s*index/i);
  });
});

it("writes each line as a path between the same two points with the same look", () => {
  const look = ' stroke-width=".4"/>';
  expect(
    shortLines(
      `<line x1="0" y1="4.5" x2="250" y2="4.5"${look}<line x1="9" y1="0" x2="9" y2="96"/><line x1="-346" y1="0" x2="-250" y2="96"/>`,
    ),
  ).toBe(`<path d="M0 4.5H250"${look}<path d="M9 0V96"/><path d="M-346 0L-250 96"/>`);
});

it("leaves a line with a closing tag as it is", () => {
  const line = '<line x1="0" y1="4" x2="9" y2="4" stroke-width=".4"></line>';
  expect(shortLines(line)).toBe(line);
});
