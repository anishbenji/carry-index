// @vitest-environment node
import { readFileSync } from "node:fs";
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

// Every assertion on committed note text is a boolean or a count with a fixed message: these tests run before the
// deploy privacy scan, so a failure diff must not print note prose, credit text or source URLs into the public CI log
// (gate r2 P2).
describe("the committed fabric notes (35 r12, P1)", () => {
  it("load through the guarded reader, every link following the public URL rule, with no broken same-site link", () => {
    const { articles } = loadContent(`${repo}content/materials`, repo);
    expect(articles.map((a) => a.sheet.path)).toEqual(SHEETS.map((s) => s.path));
    const bags = articles
      .flatMap((a) => JSON.stringify([a.lede, a.blocks, a.sources, a.credit]).match(/"\/bags\/[a-z0-9-]+"/g) ?? [])
      .map((quoted) => JSON.parse(quoted) as string);
    let broken = false;
    try {
      checkLinks(articles, ["/uhmwpe-backpacks", ...bags]);
    } catch {
      broken = true;
    }
    expect(
      broken,
      "a fabric note link breaks the public URL rule or points at nothing; run bun run build locally",
    ).toBe(false);
  });

  it("credit the series without placing the sources below the credit, which renders after them or on /sources", () => {
    const { articles } = loadContent(`${repo}content/materials`, repo);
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
    const thanks =
      "Thanks to u/strandedvariable for the r/ManyBaggers series on Nylon, X-Pac and ULTRA. Carry Journal wrote " +
      "these notes.";
    const credits = articles.map((a) => inlineText(a.credit));
    expect(credits.filter((c) => c !== thanks).length, "fabric notes whose credit is not the shared thanks").toBe(0);
    const linkCounts = articles.map((a) => a.credit.filter((node) => node.kind === "link").length);
    expect(linkCounts.filter((n) => n !== 3).length, "fabric notes whose credit does not carry three links").toBe(0);
    const outline = /\b(?:gave|provided) (?:these|the) notes (?:with )?(?:their|a) topic outline\b/i;
    expect(credits.filter((c) => outline.test(c)).length, "credits naming a topic outline").toBe(0);
    expect(credits.filter((c) => /deep[- ]dive|not taken from/i.test(c)).length, "credits with a deep-dive label").toBe(
      0,
    );
  });
});

describe("the Graflyte, comparison, UHMWPE, ULTRA and X-Pac notes", () => {
  const note = (path: string) => {
    const found = loadContent(`${repo}content/materials`, repo).articles.find((a) => a.sheet.path === path);
    if (!found) throw new Error("a committed fabric note is missing");
    return found;
  };
  const article = (path: string) => JSON.stringify(note(path));
  const count = (text: string, pattern: RegExp) => (text.match(pattern) ?? []).length;

  it("date ALUULA's missing grade weights and test methods instead of framing them as research findings (voice-sol r1, r2)", () => {
    const graflyte = article("/fabrics/graflyte");
    expect(graflyte).not.toMatch(/\bwhat(?:'s| is) missing is (?:the )?(?:data|figures|numbers)\s*:/i);
    expect(graflyte).not.toMatch(/ALUULA publishes no grade weights|supply most of its published/);
    // Dated once in the lede, under the source's own name (the Outdoor page, [^21], is another ALUULA page); the
    // weights paragraph no longer repeats it (73@voice-sol r1).
    expect(graflyte.match(/On 23 Oct 2026, ALUULA's outdoor materials page gave no grade weights/g)).toHaveLength(1);
    expect(graflyte).not.toMatch(/ALUULA's outdoor page gave no grade weights/);
    // Dated by the lede's preceding 23 Oct 2026 sentence (72 voice-sol r3 moved the partner weights there).
    expect(graflyte).toContain("On the same day, Durston listed Graflyte V-98 at 98 g/m²");
    expect(graflyte).toContain("and Arc'teryx listed Graflyte VA at 130 g/m²");
    // The recap after the missing-numbers list keeps only its conclusion (fix/71 voice-sol r4).
    expect(graflyte).toContain(
      "ALUULA's May 2024 figures give no test method or unit, so they cannot show how Graflyte compares with ULTRA at " +
        "the same weight",
    );
    expect(/ALUULA publishes no grade weights|supply most of its published/.test(graflyte), "an undated gap").toBe(
      false,
    );
    expect(count(graflyte, /On 23 Oct 2026, ALUULA's outdoor page gave no grade weights/g), "ALUULA's dated gap").toBe(
      2,
    );
    expect(graflyte.includes("On the same day, Durston listed Graflyte V-98 at 98 g/m²"), "Durston's weight").toBe(
      true,
    );
    expect(graflyte.includes("and Arc'teryx listed Graflyte VA at 130 g/m²"), "Arc'teryx's weight").toBe(true);
    // The recap after the missing-numbers list keeps only its conclusion (fix/71 voice-sol r4).
    expect(
      graflyte.includes(
        "ALUULA's May 2024 figures give no test method or unit, so they cannot show how Graflyte compares with ULTRA " +
          "at the same weight",
      ),
      "the missing-numbers conclusion",
    ).toBe(true);
    expect(
      /no figures from a standard test showed it|published results from standard tests did not establish/.test(
        graflyte,
      ),
      "the old recap",
    ).toBe(false);
    expect(
      /\bthe (?:weights|figures|numbers) above (?:come from|were taken from)\b/i.test(graflyte),
      "a table-sourcing sentence",
    ).toBe(false);
  });

  it("state Durston's Wapta 30 waterproofing caveat without editorial praise (voice-sol r4)", () => {
    const graflyte = article("/fabrics/graflyte");
    expect(
      graflyte.includes(
        "On 23 Oct 2026, Durston said the Wapta 30 hadn't been tested to a waterproofness standard and wasn't " +
          "guaranteed waterproof",
      ),
      "the Wapta 30 caveat",
    ).toBe(true);
    expect(/,\s{0,2}to (?:its|their) credit,/i.test(graflyte), "a to-its-credit aside").toBe(false);
  });

  it("put the comparison link on the Graflyte weight and keep the Wapta 30 waterproofing limit dated (voice-sol r1, r2)", () => {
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
    walk(note("/fabrics/graflyte").blocks);
    // One link to Compare, at the end of the missing-numbers section (fix/71 voice-sol r4 removed the recap that
    // carried it on the V-98 weight).
    const toCompare = links.filter((l) => l.href.startsWith("/fabrics/compare"));
    expect(toCompare.length, "links from the Graflyte note to the comparison").toBe(1);
    expect(toCompare[0]?.text === "fabric comparison", "the comparison link's label").toBe(true);
    const compare = article("/fabrics/compare");
    expect(
      compare.includes("Wapta 30 pack had no standard waterproofing test (Durston FAQ, 23 Oct 2026)"),
      "the dated Wapta 30 row",
    ).toBe(true);
    expect(/ALUULA publishes none|pack not tested to a standard/.test(compare), "an undated table cell").toBe(false);
    expect(compare.includes("On 23 Oct 2026, Durston listed Graflyte V-98 at 98 g/m²"), "Durston's dated weight").toBe(
      true,
    );
    expect(/Durston lists Graflyte/.test(compare), "Durston's undated weight").toBe(false);
  });

  it("give the abrasion ratios as published figures, each with the weight that makes it fair (voice-sol r3, r4)", () => {
    const compare = article("/fabrics/compare");
    expect(
      compare.includes(
        "By 23 Oct 2026, the published abrasion figures were 16,000+ cycles for ULTRA 800X and 4,400 for ECOPAK " +
          "EPLX840, a ratio above 3½ to 1. Both fabrics weigh about 335 g/m². At roughly 210 g/m², the published " +
          "figure for ULTRA 400X was about 18 times the figures for X-Pac VX21 and ECOPAK EPX200.",
      ),
      "the abrasion paragraph",
    ).toBe(true);
    // "Reached" reads as a head-to-head run under one setup, which the sources do not describe.
    expect(/ULTRA [48]00X reached/.test(compare), "abrasion figures framed as a head-to-head result").toBe(false);
    expect(/which are both in the same weight range/.test(compare), "the repeated weight range").toBe(false);
  });

  it("open the comparison with the rule for a direct comparison, not a signpost (voice-sol r4)", () => {
    const lede = inlineText(note("/fabrics/compare").lede);
    expect(
      lede.includes(
        "A direct comparison needs matching test methods and units. The tables name the methods the sources give.",
      ),
      "the comparison rule in the lede",
    ).toBe(true);
    expect(/After that, a direct comparison|methods where they're stated/.test(lede), "the old signpost").toBe(false);
  });

  it("date the Graflyte lede's partner weights instead of saying partner brands publish them (voice-sol r3)", () => {
    const graflyte = note("/fabrics/graflyte");
    // Footnote markers drop out of the text, leaving a space before the punctuation that followed them.
    const lede = inlineText(graflyte.lede)
      .replace(/\s+/g, " ")
      .replace(/ ([.,])/g, "$1");
    // Counts and booleans with fixed messages keep note text out of the public CI log on failure.
    // 73@voice-sol r1 names the source "outdoor materials page" ([^21], the Outdoor page, is another ALUULA page).
    expect(
      lede.includes("On 23 Oct 2026, ALUULA's outdoor materials page gave no grade weights"),
      "ALUULA's dated gap",
    ).toBe(true);
    expect(
      lede.includes(
        "On the same day, Durston listed Graflyte V-98 at 98 g/m² and Arc'teryx listed Graflyte VA at 130 g/m².",
      ),
      "the dated partner weights in the lede",
    ).toBe(true);
    expect(/Partner brands publish/i.test(JSON.stringify(graflyte)), "an undated partner-publishing claim").toBe(false);
    // The grades paragraph keeps ALUULA's gap but leaves the two partner weights to the lede and the table above it.
    const partnerWeights = count(JSON.stringify(graflyte), /Durston listed Graflyte V-98 at 98 g\/m²/g);
    expect(partnerWeights, "partner weight sentences in the Graflyte note").toBe(1);
  });

  it("date Avient's steel claim by its release and attribute Solstice's directly, dated by when its page was read (gate r1 P3, voice-sol r4)", () => {
    const uhmwpe = article("/fabrics/uhmwpe");
    expect(uhmwpe.includes("In a release dated 15 Apr 2026, Avient described its fibre as"), "Avient's date").toBe(
      true,
    );
    expect(
      uhmwpe.includes(
        "On 23 Oct 2026, Solstice's Spectra page described its fibre as 15 times stronger than steel by weight",
      ),
      "Solstice's direct, dated claim",
    ).toBe(true);
    expect(/Solstice's Spectra page said the same/.test(uhmwpe), "Solstice's claim by back-reference").toBe(false);
    expect(/On 23 Oct 2026, Avient/.test(uhmwpe), "Avient's claim dated by the reading day").toBe(false);
    const ultra = article("/fabrics/ultra");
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
    // CORDURA as the maker writes it (docs/writing.md S-2).
    expect(xpac.includes("Most styles use 210–500 denier woven nylon, including CORDURA."), "the face layer").toBe(
      true,
    );
    expect(/\(210D–500D\)/.test(xpac), "denier shorthand in the face layer").toBe(false);
    expect(/\b\d{2,4}[–-]\d{2,4} denier (?:woven|nylon|polyester)\b/i.test(xpac), "an open denier modifier").toBe(
      false,
    );
  });
});

describe("the fabric notes after 73@voice-sol r2", () => {
  // The Markdown as written: claim tags and footnote markers stay visible, so a tag's position can be asserted.
  const note = (id: string) => readFileSync(`${repo}content/materials/articles/${id}.md`, "utf8");

  it("state facts where the hub, the Venom note and the ULTRA note explained the author's choices", () => {
    const hub = note("index");
    expect(hub).toContain(
      "A fabric's construction shapes how it behaves. Textile standards treat coated and laminated fabrics separately " +
        "from plain weaves [^1][^2].",
    );
    expect(hub).not.toMatch(/these pages sort bag fabrics|the grouping is mine/i);
    const uhmwpe = note("uhmwpe");
    expect(uhmwpe).toContain(
      "Venom uses different test methods from Challenge ULTRA and DP's X-Pac, so their results aren't directly " +
        "comparable ([test comparison](/fabrics/compare)).",
    );
    expect(uhmwpe).not.toMatch(/sit in the same column/);
    expect(uhmwpe).toContain("UHMWPE is used in 6 fabric constructions.");
    const ultra = note("ultra");
    expect(ultra).toContain(
      "Challenge uses one-word style names. Bag makers generally write them with a space, as in ULTRA 200X.",
    );
    expect(ultra).not.toMatch(/and so do I/);
  });

  it("keep the Graflyte construction, name table and claims to what the sources say", () => {
    const graflyte = note("graflyte");
    expect(graflyte).not.toMatch(/All of them describe|catalogue-to-family matches are estimates|seven months/);
    expect(graflyte).toContain(
      "Graflyte joins a woven UHMWPE face to polyethylene film without glue or a polyester layer. The exact layer " +
        "count and film grade vary across the descriptions above. As of 23 Oct 2026, ALUULA had published no " +
        "Graflyte layup.",
    );
    expect(graflyte).toContain("| Family and partner names | Likely ALUULA catalogue equivalent | g/m² | Source |");
    expect(graflyte).toContain("| V-98 | 100% UHMWPE weave | 98 (Durston) |");
    expect(graflyte).toContain("| VA | 200d weave | 130 (Arc'teryx) |");
    expect(graflyte).toContain(
      "Arc'teryx's 130 g/m² Graflyte VA is 5 g/m² above Carryology's range [^2][^16]. On 23 Oct 2026, neither " +
        "ALUULA nor Arc'teryx gave a catalogue number for it [^2][^7].",
    );
    expect(graflyte).toContain(
      "Durston said ULTRA 200X was about 30% heavier, with about 30% less tear strength and abrasion resistance " +
        "*(maker claim)* [^8]. It gave no test method or data.",
    );
    expect(graflyte).toContain("an athlete's account of 7 months of near-daily alpine use");
  });

  it("date Compare's source gaps and keep its tear, waterproofing and trade-off lines to the evidence", () => {
    const compare = note("compare");
    expect(compare).not.toMatch(
      /publishes no abrasion|tear hardest|tear far harder|Zips and seams leak first|It costs more|won't stay waterproof/,
    );
    expect(compare).toContain("### Warp tear at similar weights");
    expect(compare).toContain(
      "ULTRA 200X takes 459 N to tear in the warp at 155 g/m², and X-Pac UX20 sT takes 533 N at 161 g/m² [^2][^11].",
    );
    expect(compare).toContain(
      "On 23 Oct 2026, Dyneema's Fabric Finder gave no abrasion figures for its composites [^38].",
    );
    expect(compare).toContain("Laminate pack reviews report leaks at zips and other closures.");
    expect(compare).toContain(
      "On 23 Oct 2026, Extremtextil listed ULTRA 200X at €67.90 a metre [^13]. ULTRA is stiff and rustles [^34]. " +
        "High heat can damage its UHMWPE fibre [^52].",
    );
    expect(compare).toContain(
      "The exposed film scuffs, and damage to the film can let water through. A woven face protects the film and " +
        "adds weight [^53][^54]. DCF creases whiten [^53][^54].",
    );
  });

  it("date X-Pac's naming sources, write generic DCF deniers in the house form and qualify ECOPAK's likeness", () => {
    const xpac = note("x-pac");
    expect(xpac).toContain(
      "In an ALPAKA interview published 1 Aug 2022, a DP sales manager said the number reflects the face denier " +
        "[^25].\n\n- **The digits**",
    );
    expect(xpac).toContain('On 23 Oct 2026, DP\'s hyperTEC pages gave no expansion of "sT" [^39][^40].');
    expect(xpac).not.toMatch(/once said|Across DP's product pages|doesn't say what "sT" stands for/);
    const dcf = note("dcf");
    // Dyneema's grade names carry no denier, so every denier on the page is the site's own: one form (S-1).
    expect(dcf).not.toMatch(/\b\d+d\b/);
    expect(dcf).toContain("50-denier polyester (3.2, 3.8), 70-denier nylon (5.0) or 150-denier polyester (5.1, 5.9)");
    expect(note("ecopak")).toContain(
      "Like standard X-Pac laminates, ECOPAK has a woven face, diagonal reinforcing yarns and a waterproof film. " +
        "Some styles add a fabric backer.",
    );
  });
});
