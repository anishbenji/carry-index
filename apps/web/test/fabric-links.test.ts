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
    for (const article of articles) {
      const credit = JSON.stringify(article.credit);
      expect(credit, article.sheet.path).not.toMatch(/sources (below|above)/);
    }
  });

  it("end the series credit with the shared authorship line, without narrating any checking (voice-sol P1)", () => {
    const { articles } = loadContent(`${repo}content/materials`, repo);
    for (const article of articles) {
      const last = article.credit.at(-1);
      expect(last?.kind, article.sheet.path).toBe("text");
      expect(last?.kind === "text" ? last.text : "", article.sheet.path).toBe("). Carry Journal wrote these notes.");
      expect(JSON.stringify(article.credit), article.sheet.path).not.toMatch(/checked|Text is original/);
    }
  });
});
