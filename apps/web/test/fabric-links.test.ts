// @vitest-environment node
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { checkLinks, loadContent, SHEETS } from "../build/notes.ts";
import { inlineText } from "../src/markdown.ts";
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
      return last?.kind !== "text" || last.text !== ". Carry Journal wrote these notes.";
    }).length;
    expect(unsigned, "fabric notes whose credit does not end with the shared authorship line").toBe(0);
    const narrating = articles.filter((a) => /checked|Text is original/.test(JSON.stringify(a.credit))).length;
    expect(narrating, "fabric notes whose credit narrates checking").toBe(0);
  });

  it("thank the series' author by name, without the deep-dive label, a defensive contrast or the topic outline (F-6, voice-sol r1)", () => {
    const { articles } = loadContent(`${repo}content/materials`, repo);
    for (const article of articles) {
      const credit = inlineText(article.credit);
      expect(credit, article.sheet.path).toBe(
        "Thanks to u/strandedvariable for the r/ManyBaggers series on Nylon, X-Pac and ULTRA. Carry Journal wrote " +
          "these notes.",
      );
      expect(
        article.credit.flatMap((node) => (node.kind === "link" ? [node.href] : [])),
        article.sheet.path,
      ).toHaveLength(3);
      expect(credit, article.sheet.path).not.toMatch(
        /\b(?:gave|provided) (?:these|the) notes (?:with )?(?:their|a) topic outline\b/i,
      );
      expect(credit, article.sheet.path).not.toMatch(/deep[- ]dive|not taken from/i);
    }
  });
});

describe("the Graflyte and comparison notes", () => {
  const article = (path: string) => {
    const found = loadContent(`${repo}content/materials`, repo).articles.find((a) => a.sheet.path === path);
    if (!found) throw new Error(`no article at ${path}`);
    return JSON.stringify(found);
  };

  it("date ALUULA's missing grade weights and test methods instead of framing them as research findings (voice-sol r1, r2)", () => {
    const graflyte = article("/fabrics/graflyte");
    expect(graflyte).not.toMatch(/\bwhat(?:'s| is) missing is (?:the )?(?:data|figures|numbers)\s*:/i);
    expect(graflyte).not.toMatch(/ALUULA publishes no grade weights|supply most of its published/);
    expect(graflyte.match(/On 23 Oct 2026, ALUULA's outdoor page gave no grade weights/g)).toHaveLength(2);
    expect(graflyte).toContain("On the same day, Durston listed Graflyte V-98 at 98 g/m²");
    expect(graflyte).toContain("and Arc'teryx listed Graflyte VA at 130 g/m²");
    // The recap after the missing-numbers list keeps only its conclusion (fix/71 voice-sol r4).
    expect(graflyte).toContain(
      "ALUULA's May 2024 figures give no test method or unit, so they cannot show how Graflyte compares with ULTRA at " +
        "the same weight",
    );
    expect(graflyte).not.toMatch(/no figures from a standard test showed it/);
    expect(graflyte).not.toMatch(/published results from standard tests did not establish/);
    expect(graflyte).not.toMatch(/\bthe (?:weights|figures|numbers) above (?:come from|were taken from)\b/i);
  });

  it("put the comparison link on the Graflyte weight and keep the Wapta 30 waterproofing limit dated (voice-sol r1, r2)", () => {
    const graflyte = loadContent(`${repo}content/materials`, repo).articles.find(
      (a) => a.sheet.path === "/fabrics/graflyte",
    );
    const links: { href: string; text: string }[] = [];
    const walk = (value: unknown): void => {
      if (Array.isArray(value)) value.forEach(walk);
      else if (value && typeof value === "object") {
        const node = value as Record<string, unknown>;
        if (node.kind === "link" && typeof node.href === "string") {
          links.push({ href: node.href, text: inlineText(node.content as Parameters<typeof inlineText>[0]) });
        }
        Object.values(node).forEach(walk);
      }
    };
    walk(graflyte?.blocks);
    // One link to Compare, at the end of the missing-numbers section (fix/71 voice-sol r4 removed the recap that
    // carried it on the V-98 weight).
    expect(links.filter((l) => l.href.startsWith("/fabrics/compare")).map((l) => l.text)).toEqual([
      "fabric comparison",
    ]);
    const compare = article("/fabrics/compare");
    expect(compare).toContain("Wapta 30 pack had no standard waterproofing test (Durston FAQ, 23 Oct 2026)");
    expect(compare).not.toMatch(/ALUULA publishes none|pack not tested to a standard/);
    expect(compare).toContain("On 23 Oct 2026, Durston listed Graflyte V-98 at 98 g/m²");
    expect(compare).not.toMatch(/Durston lists Graflyte/);
    // Each abrasion ratio sits with the weight that makes it a fair comparison, under one dated setup (voice-sol r3).
    expect(compare).toContain(
      "In the figures published by 23 Oct 2026, ULTRA 800X reached 16,000+ abrasion cycles, more than 3½ times " +
        "ECOPAK EPLX840's 4,400. Both fabrics weigh about 335 g/m². At around 210 g/m², ULTRA 400X reached about 18 " +
        "times as many cycles as X-Pac VX21 and ECOPAK EPX200, which are both in the same weight range.",
    );
    expect(compare).not.toMatch(/ULTRA 400X had about 18 times|The published figures put ULTRA 400X/);
  });

  it("date the Graflyte lede's partner weights instead of saying partner brands publish them (voice-sol r3)", () => {
    const graflyte = loadContent(`${repo}content/materials`, repo).articles.find(
      (a) => a.sheet.path === "/fabrics/graflyte",
    );
    // Footnote markers drop out of the text, leaving a space before the punctuation that followed them.
    const lede = inlineText(graflyte?.lede ?? [])
      .replace(/\s+/g, " ")
      .replace(/ ([.,])/g, "$1");
    // Counts and booleans with fixed messages keep note text out of the public CI log on failure.
    expect(lede.includes("On 23 Oct 2026, ALUULA's outdoor page gave no grade weights"), "ALUULA's dated gap").toBe(
      true,
    );
    expect(
      lede.includes(
        "On the same day, Durston listed Graflyte V-98 at 98 g/m² and Arc'teryx listed Graflyte VA at 130 g/m².",
      ),
      "the dated partner weights in the lede",
    ).toBe(true);
    expect(/Partner brands publish/i.test(JSON.stringify(graflyte)), "an undated partner-publishing claim").toBe(false);
    // The grades paragraph keeps ALUULA's gap but leaves the two partner weights to the lede and the table above it.
    const partnerWeights = JSON.stringify(graflyte).match(/Durston listed Graflyte V-98 at 98 g\/m²/g) ?? [];
    expect(partnerWeights.length, "partner weight sentences in the Graflyte note").toBe(1);
  });

  it("date Avient's steel claim by its release and Solstice's by when its page was read (gate r1 P3)", () => {
    const uhmwpe = JSON.stringify(
      loadContent(`${repo}content/materials`, repo).articles.find((a) => a.sheet.path === "/fabrics/uhmwpe"),
    );
    expect(uhmwpe.includes("In a release dated 15 Apr 2026, Avient described its fibre as"), "Avient's date").toBe(
      true,
    );
    expect(uhmwpe.includes("As of 23 Oct 2026, Solstice's Spectra page said the same"), "Solstice's date").toBe(true);
    expect(/On 23 Oct 2026, Avient/.test(uhmwpe), "Avient's claim dated by the reading day").toBe(false);
    const ultra = JSON.stringify(
      loadContent(`${repo}content/materials`, repo).articles.find((a) => a.sheet.path === "/fabrics/ultra"),
    );
    expect(ultra.includes('said 15 times \\"by weight\\" on 15 Apr 2026'), "Avient's date on the ULTRA note").toBe(
      true,
    );
    expect(
      ultra.includes("as did Solstice's Spectra page as of 23 Oct 2026"),
      "Solstice's date on the ULTRA note",
    ).toBe(true);
    expect(/Avient and Solstice, which now make/.test(ultra), "the undated ULTRA note sentence").toBe(false);
  });

  it("spell out denier in the X-Pac face-fabric layer (voice-sol r3)", () => {
    const xpac = JSON.stringify(
      loadContent(`${repo}content/materials`, repo).articles.find((a) => a.sheet.path === "/fabrics/x-pac"),
    );
    expect(xpac.includes("Most styles use 210–500 denier woven nylon, including Cordura."), "the face layer").toBe(
      true,
    );
    expect(/\(210D–500D\)/.test(xpac), "denier shorthand in the face layer").toBe(false);
  });
});
