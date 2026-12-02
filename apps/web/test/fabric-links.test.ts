// @vitest-environment node
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { checkLinks, loadContent, SHEETS } from "../build/notes.ts";
import { FAMILIES } from "../src/pages.tsx";

const repo = fileURLToPath(new URL("../../../", import.meta.url));

describe("the listing's fabric family cards", () => {
  it("each link to a fabric note the build makes, at a section it has", () => {
    const { articles } = loadContent(`${repo}content/materials`);
    // Every heading with an anchor counts, ## and ### alike, as `checkLinks` resolves them.
    const sections = new Map(
      articles.map((a) => [
        a.sheet.path,
        new Set(a.blocks.flatMap((b) => (b.kind === "heading" && b.id ? [b.id] : []))),
      ]),
    );
    for (const family of FAMILIES) {
      const [path = "", anchor] = family.href.split("#");
      expect(sections.has(path), family.href).toBe(true);
      if (anchor !== undefined) expect(sections.get(path)?.has(anchor), family.href).toBe(true);
    }
  });
});

describe("the committed fabric notes (35 r12, P1)", () => {
  it("load through the guarded reader, every link following the public URL rule, with no broken same-site link", () => {
    const { articles } = loadContent(`${repo}content/materials`, repo);
    expect(articles.map((a) => a.sheet.path)).toEqual(SHEETS.map((s) => s.path));
    const bags = articles
      .flatMap((a) => JSON.stringify([a.lede, a.blocks, a.sources, a.credit]).match(/"\/bags\/[a-z0-9-]+"/g) ?? [])
      .map((quoted) => JSON.parse(quoted) as string);
    expect(() => checkLinks(articles, ["/uhmwpe-backpacks", ...bags])).not.toThrow();
  });

  it("credit the series without placing the sources below the credit, which renders after them or on /sources", () => {
    const { articles } = loadContent(`${repo}content/materials`, repo);
    // Counts with fixed messages keep source-derived credit text out of the public CI log on failure.
    const placed = articles.filter((a) => /sources (below|above)/.test(JSON.stringify(a.credit))).length;
    expect(placed, "fabric notes whose credit places the sources below or above it").toBe(0);
  });

  it("end the series credit with the shared authorship line, without narrating any checking (voice-sol P1)", () => {
    const { articles } = loadContent(`${repo}content/materials`, repo);
    const unsigned = articles.filter((a) => {
      const last = a.credit.at(-1);
      return last?.kind !== "text" || last.text !== "). Carry Journal wrote these notes.";
    }).length;
    expect(unsigned, "fabric notes whose credit does not end with the shared authorship line").toBe(0);
    const narrating = articles.filter((a) => /checked|Text is original/.test(JSON.stringify(a.credit))).length;
    expect(narrating, "fabric notes whose credit narrates checking").toBe(0);
  });

  it("thank the series' author by name, without the deep-dive label or a defensive contrast (F-6)", () => {
    const { articles } = loadContent(`${repo}content/materials`, repo);
    for (const article of articles) {
      const credit = article.credit.map((node) => (node.kind === "text" ? node.text : "")).join("");
      expect(credit, article.sheet.path).toMatch(
        /^Thanks to u\/strandedvariable, whose series on r\/ManyBaggers gave these notes their topic outline \(/,
      );
      expect(credit, article.sheet.path).toMatch(/\)\. Carry Journal wrote these notes\.$/);
      expect(credit, article.sheet.path).not.toMatch(/deep[- ]dive|not taken from/i);
    }
  });
});
