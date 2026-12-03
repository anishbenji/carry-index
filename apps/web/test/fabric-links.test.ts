// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { inputReader, RepoInputError } from "../../../packages/deploy/src/repo-read.ts";
import { checkLinks, loadContent, SHEETS } from "../build/notes.ts";
import { inlineText } from "../src/markdown.ts";
import { FAMILIES } from "../src/pages.tsx";

const repo = fileURLToPath(new URL("../../../", import.meta.url));

/*
 * Every assertion in this file is a boolean or a count with a fixed message. These tests run before the deploy
 * privacy scan, so a failure must not print note prose, credit text or source URLs into the public CI log: Vitest
 * prints a string matcher's whole subject in its diff (gate r2 P2, 73@security-sol r1 P1). The Markdown is read only
 * through the build's guarded reader, which refuses a link anywhere in the path (35 r9). The last block of this file
 * holds the rule to both.
 */

const articles = () => loadContent(`${repo}content/materials`, repo).articles;
const articleText = inputReader(repo, "content/materials/articles");
/** A note's Markdown as written: claim tags and footnote markers stay visible, so a tag's position can be asserted. */
const markdown = (id: string) => articleText.read(`${id}.md`);
const count = (text: string, pattern: RegExp) => (text.match(pattern) ?? []).length;
/** How many of `phrases` the text lacks. */
const missing = (text: string, phrases: readonly string[]) => phrases.filter((p) => !text.includes(p)).length;

describe("the listing's fabric family cards", () => {
  it("each link to a fabric note the build makes, at a section it has", () => {
    // Every heading with an anchor counts, ## and ### alike, as `checkLinks` resolves them.
    const sections = new Map(
      articles().map((a) => [
        a.sheet.path,
        new Set(a.blocks.flatMap((b) => (b.kind === "heading" && b.id ? [b.id] : []))),
      ]),
    );
    const broken = FAMILIES.filter((family) => {
      const [path = "", anchor] = family.href.split("#");
      return !sections.has(path) || (anchor !== undefined && !sections.get(path)?.has(anchor));
    }).length;
    expect(broken, "family cards linking to a missing note or section").toBe(0);
  });
});

describe("the committed fabric notes (35 r12, P1)", () => {
  it("load through the guarded reader, every link following the public URL rule, with no broken same-site link", () => {
    const loaded = articles();
    const order = loaded.map((a) => a.sheet.path).join(" ") === SHEETS.map((s) => s.path).join(" ");
    expect(order, "the notes load in sheet order").toBe(true);
    const bags = loaded
      .flatMap((a) => JSON.stringify([a.lede, a.blocks, a.sources, a.credit]).match(/"\/bags\/[a-z0-9-]+"/g) ?? [])
      .map((quoted) => JSON.parse(quoted) as string);
    let broken = false;
    try {
      checkLinks(loaded, ["/uhmwpe-backpacks", ...bags]);
    } catch {
      broken = true;
    }
    expect(
      broken,
      "a fabric note link breaks the public URL rule or points at nothing; run bun run build locally",
    ).toBe(false);
  });

  it("credit the series without placing the sources below the credit, which renders after them or on /sources", () => {
    const placed = articles().filter((a) => /sources (below|above)/.test(JSON.stringify(a.credit))).length;
    expect(placed, "fabric notes whose credit places the sources below or above it").toBe(0);
  });

  it("end the series credit with the shared authorship line, without narrating any checking (voice-sol P1)", () => {
    const loaded = articles();
    const unsigned = loaded.filter((a) => {
      const last = a.credit.at(-1);
      return last?.kind !== "text" || last.text !== ". Carry Journal wrote these notes.";
    }).length;
    expect(unsigned, "fabric notes whose credit does not end with the shared authorship line").toBe(0);
    const narrating = loaded.filter((a) => /checked|Text is original/.test(JSON.stringify(a.credit))).length;
    expect(narrating, "fabric notes whose credit narrates checking").toBe(0);
  });

  it("thank the series' author by name, without the deep-dive label, a defensive contrast or the topic outline (F-6, voice-sol r1)", () => {
    const loaded = articles();
    const thanks =
      "Thanks to u/strandedvariable for the r/ManyBaggers series on Nylon, X-Pac and ULTRA. Carry Journal wrote " +
      "these notes.";
    const credits = loaded.map((a) => inlineText(a.credit));
    expect(credits.filter((c) => c !== thanks).length, "fabric notes whose credit is not the shared thanks").toBe(0);
    const linkCounts = loaded.map((a) => a.credit.filter((node) => node.kind === "link").length);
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
    const found = articles().find((a) => a.sheet.path === path);
    if (!found) throw new Error("a committed fabric note is missing");
    return found;
  };

  it("date ALUULA's missing grade weights and test methods instead of framing them as research findings (voice-sol r1, r2)", () => {
    const graflyte = markdown("graflyte");
    expect(/\bwhat(?:'s| is) missing is (?:the )?(?:data|figures|numbers)\s*:/i.test(graflyte), "a reveal colon").toBe(
      false,
    );
    expect(/ALUULA publishes no grade weights|supply most of its published/.test(graflyte), "an undated gap").toBe(
      false,
    );
    // Dated once in the lede, under the source's own name (the Outdoor page, [^21], is another ALUULA page); the
    // weights paragraph no longer repeats it (73@voice-sol r1).
    expect(
      count(graflyte, /On 23 Oct 2026, ALUULA's outdoor materials page gave no grade weights/g),
      "ALUULA's dated gap",
    ).toBe(1);
    expect(/ALUULA's outdoor page gave no grade weights/.test(graflyte), "the gap under another page's name").toBe(
      false,
    );
    // Dated by the lede's preceding 23 Oct 2026 sentence (72 voice-sol r3 moved the partner weights there).
    expect(
      missing(graflyte, [
        "On the same day, Durston listed Graflyte V-98 at 98 g/m²",
        "and Arc'teryx listed Graflyte VA at 130 g/m²",
        // The deck's missing units and methods are stated once, in the testing section (73 voice-sol r7).
        "ALUULA's May 2024 investor deck charts abrasion and tear figures for V-120, V-98, V-78 and V-52 against " +
          "unnamed competitors, without units or test methods [^25].",
        "- **Test data:** [Tear, abrasion and waterproofing](#numbers)",
      ]),
      "dated partner weights or the deck's missing units and methods",
    ).toBe(0);
    expect(
      count(graflyte, /ALUULA's May 2024[^.]*(?:no test method|without (?:units or )?(?:a )?test methods?)/g),
      "the deck's test-method gap",
    ).toBe(1);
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
    const graflyte = markdown("graflyte");
    expect(
      graflyte.includes(
        "On 23 Oct 2026, Durston said the Wapta 30 had no standard waterproofing test and was not guaranteed " +
          "waterproof [^8].",
      ),
      "the Wapta 30 caveat",
    ).toBe(true);
    expect(/,\s{0,2}to (?:its|their) credit,|Durston also said/i.test(graflyte), "a to-its-credit aside").toBe(false);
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
    const compare = markdown("compare");
    expect(
      missing(compare, [
        "Wapta 30 pack had no standard waterproofing test (Durston FAQ, 23 Oct 2026)",
        "On 23 Oct 2026, Durston listed Graflyte V-98 at 98 g/m²",
      ]),
      "the dated Wapta 30 row or Durston's dated weight",
    ).toBe(0);
    expect(/ALUULA publishes none|pack not tested to a standard/.test(compare), "an undated table cell").toBe(false);
    expect(/Durston lists Graflyte/.test(compare), "Durston's undated weight").toBe(false);
  });

  it("give the abrasion ratios as calculated from published figures, going straight to the field reports (voice-sol r3, r4, r9)", () => {
    const compare = markdown("compare");
    expect(
      compare.includes(
        "On 23 Oct 2026, DP and Challenge gave no wheel, load or end point. At about 335 g/m², Challenge listed " +
          "16,000+ cycles for ULTRA 800X and 4,400 for ECOPAK EPLX840. The listed counts differ by more than 3.5 to " +
          "1 *(my calculation)*. At about 210 g/m², the listed counts were 8,800 for ULTRA 400X and 500 each for " +
          "X-Pac VX21 and ECOPAK EPX200, about 18 to 1 on the spec sheets *(my calculation)* [^4][^8][^11]. One " +
          "reviewer found",
      ),
      "the abrasion paragraph",
    ).toBe(true);
    // "Reached" reads as a head-to-head run under one setup, which the sources do not describe.
    expect(/ULTRA [48]00X reached/.test(compare), "abrasion figures framed as a head-to-head result").toBe(false);
    expect(/which are both in the same weight range/.test(compare), "the repeated weight range").toBe(false);
    expect(/Field reports are more mixed|more mixed than the lab numbers/.test(compare), "a teaser").toBe(false);
  });

  it("open the comparison with the rule for a direct comparison, not a signpost (voice-sol r4)", () => {
    const lede = inlineText(note("/fabrics/compare").lede);
    expect(
      lede.includes("a direct comparison requires matching test methods and units"),
      "the comparison rule in the lede",
    ).toBe(true);
    expect(
      /After that, a direct comparison|methods where they['’]re stated|the rest of the set builds to/.test(lede),
      "the old signpost",
    ).toBe(false);
  });

  it("date the Graflyte lede's partner weights instead of saying partner brands publish them (voice-sol r3)", () => {
    const graflyte = note("/fabrics/graflyte");
    // Footnote markers drop out of the text, leaving a space before the punctuation that followed them.
    const lede = inlineText(graflyte.lede)
      .replace(/\s+/g, " ")
      .replace(/ ([.,])/g, "$1");
    // 73@voice-sol r1 names the source "outdoor materials page" ([^21], the Outdoor page, is another ALUULA page).
    expect(
      missing(lede, [
        "On 23 Oct 2026, ALUULA’s outdoor materials page gave no grade weights",
        "On the same day, Durston listed Graflyte V-98 at 98 g/m² and Arc’teryx listed Graflyte VA at 130 g/m².",
      ]),
      "the dated gap or partner weights in the lede",
    ).toBe(0);
    expect(/Partner brands publish/i.test(JSON.stringify(graflyte)), "an undated partner-publishing claim").toBe(false);
    // The grades paragraph keeps ALUULA's gap but leaves the two partner weights to the lede and the table above it.
    const partnerWeights = count(JSON.stringify(graflyte), /Durston listed Graflyte V-98 at 98 g\/m²/g);
    expect(partnerWeights, "partner weight sentences in the Graflyte note").toBe(1);
  });

  it("date Avient's steel claim by its release and attribute Solstice's directly, dated by when its page was read (gate r1 P3, voice-sol r4)", () => {
    const uhmwpe = markdown("uhmwpe");
    expect(
      missing(uhmwpe, [
        "In a release dated 15 Apr 2026, Avient described its fibre as",
        "On 23 Oct 2026, Solstice Advanced Materials' Spectra page described its fibre as 15 times stronger than " +
          "steel by weight *(maker claim)* [^6].",
        // The steel-grade caveat for all three fibre makers sits in one place (73 voice-sol r11).
        "As of 23 Oct 2026, none of the three named a steel grade.",
      ]),
      "Avient's date or Solstice's direct, dated claim",
    ).toBe(0);
    expect(/Solstice's Spectra page said the same/.test(uhmwpe), "Solstice's claim by back-reference").toBe(false);
    expect(/On 23 Oct 2026, Avient/.test(uhmwpe), "Avient's claim dated by the reading day").toBe(false);
    const ultra = markdown("ultra");
    // The ULTRA note keeps Challenge's own claim and points to the fibre note for the fibre makers' (73 voice-sol r11).
    expect(
      missing(ultra, [
        "On 23 Oct 2026, Challenge said UHMWPE had 15 times the tensile strength of steel at the same weight " +
          "*(maker claim)* [^4].",
        "See [the UHMWPE fibre note](/fabrics/uhmwpe#fibre) for the fibre makers' steel claims.",
      ]),
      "Challenge's dated claim or the fibre-note link on the ULTRA note",
    ).toBe(0);
    expect(/Avient|Solstice/.test(ultra), "the fibre makers' claims repeated on the ULTRA note").toBe(false);
    expect(/Avient and Solstice, which now make/.test(ultra), "the undated ULTRA note sentence").toBe(false);
  });

  it("spell out denier on first use in the X-Pac face-fabric layer, with CORDURA as its maker writes it (voice-sol r3, r4)", () => {
    const xpac = markdown("x-pac");
    // S-1 asks for "-denier" on first use; S-2 for CORDURA in capitals.
    expect(
      xpac.includes("Most styles use woven nylon in the 210- to 500-denier range, including CORDURA."),
      "the face layer",
    ).toBe(true);
    expect(/\(210D–500D\)/.test(xpac), "denier shorthand in the face layer").toBe(false);
    expect(/\b\d{2,4}[–-]\d{2,4} denier (?:woven|nylon|polyester)\b/i.test(xpac), "an open denier modifier").toBe(
      false,
    );
  });
});

describe("the fabric notes after 73@voice-sol r2", () => {
  it("state facts where the hub, the Venom note and the ULTRA note explained the author's choices", () => {
    const hub = markdown("index");
    expect(
      hub.includes(
        "A fabric's construction shapes how it behaves. Textile standards treat coated and laminated fabrics " +
          "separately from plain weaves [^1][^2].",
      ),
      "the hub's construction sentence",
    ).toBe(true);
    expect(/these pages sort bag fabrics|the grouping is mine/i.test(hub), "the hub narrating its grouping").toBe(
      false,
    );
    const uhmwpe = markdown("uhmwpe");
    expect(
      missing(uhmwpe, [
        "Venom uses different test methods from Challenge ULTRA and DP's X-Pac, so their results aren't directly " +
          "comparable ([test comparison](/fabrics/compare)).",
        "UHMWPE is used in 6 fabric constructions.",
      ]),
      "the UHMWPE note's Venom and construction sentences",
    ).toBe(0);
    expect(/sit in the same column/.test(uhmwpe), "the column aside").toBe(false);
    const ultra = markdown("ultra");
    // The style table's "as Challenge writes it" column shows both spellings, so the undated naming aside is cut (73
    // voice-sol r11).
    expect(
      ultra.includes("Challenge sells its woven pack fabrics as UltraWeave™ and the wider family as ULTRA™ [^4].\n"),
      "the ULTRA naming sentence",
    ).toBe(true);
    expect(/one-word style names|generally write them/.test(ultra), "the undated naming aside").toBe(false);
    expect(/and so do I/.test(ultra), "the author's naming choice").toBe(false);
  });

  it("keep the Graflyte construction, name table and claims to what the sources say", () => {
    const graflyte = markdown("graflyte");
    expect(
      /All of them describe|catalogue-to-family matches are estimates|seven months/.test(graflyte),
      "an old Graflyte phrasing",
    ).toBe(false);
    expect(
      missing(graflyte, [
        "| Family and partner names | Likely ALUULA catalogue equivalent | g/m² | Source |",
        "| V-98 | 100% UHMWPE weave | 98 (Durston) |",
        "| VA | 200-denier weave | 130 (Arc'teryx) |",
        "Arc'teryx's 130 g/m² Graflyte VA is 5 g/m² above Carryology's range [^2][^16]. On 23 Oct 2026, neither " +
          "ALUULA nor Arc'teryx gave a catalogue number for it [^2][^7].",
        "Durston said ULTRA 200X was about 30% heavier, with about 30% less tear strength and abrasion resistance " +
          "*(maker claim)* [^8]. Durston gave no test method or data [^8].",
        "an athlete's account of 7 months of near-daily alpine use",
      ]),
      "a Graflyte table row or sourced claim",
    ).toBe(0);
  });

  it("date Compare's source gaps and keep its tear, waterproofing and trade-off lines to the evidence", () => {
    const compare = markdown("compare");
    expect(
      /publishes no abrasion|tear hardest|tear far harder|Zips and seams leak first|It costs more|won't stay waterproof/.test(
        compare,
      ),
      "an old Compare phrasing",
    ).toBe(false);
    expect(
      missing(compare, [
        "### Warp tear at similar weights",
        // Each maker's tear figures stand alone, with the method each source names (73 voice-sol r11), and DP's
        // missing method is dated (r12).
        "At 155 g/m², Challenge lists ULTRA 200X at 459 N warp and 592 N fill under ASTM D2261 [^11]. At 161 g/m², DP " +
          "lists UX20 sT at 533 N warp and 480 N fill [^2]. On 23 Oct 2026, Extremtextil named ASTM D2261 for UX20 sT " +
          "[^30]. On 23 Oct 2026, DP gave no tear method for its figures [^2].",
        "On 23 Oct 2026, Dyneema's Fabric Finder gave no abrasion figures for its composites [^38].",
        "Laminate pack reviews report leaks at zips and other closures.",
        "On 23 Oct 2026, Extremtextil listed ULTRA 200X at €67.90 a metre [^13]. ULTRA is stiff and rustles [^34]. " +
          "High heat can damage its UHMWPE fibre [^52].",
        "The exposed film scuffs, and damage to the film can let water through. A woven face protects the film and " +
          "adds weight [^53][^54]. DCF creases whiten [^53][^54].",
      ]),
      "a Compare heading or sourced line",
    ).toBe(0);
  });

  it("date X-Pac's naming sources, write generic DCF deniers in the house form and qualify ECOPAK's likeness", () => {
    const xpac = markdown("x-pac");
    expect(
      missing(xpac, [
        "In an ALPAKA interview published 1 Aug 2022, a DP sales manager said the number reflects the face denier " +
          "[^25].\n\n- **The digits**",
        'On 23 Oct 2026, DP\'s hyperTEC pages gave no expansion of "sT" [^39][^40].',
      ]),
      "a dated X-Pac naming source",
    ).toBe(0);
    expect(
      /once said|Across DP's product pages|doesn't say what "sT" stands for/.test(xpac),
      "an undated naming source",
    ).toBe(false);
    const dcf = markdown("dcf");
    // Dyneema's grade names carry no denier, so every denier on the page is the site's own: one form (S-1).
    expect(/\b\d+d\b/.test(dcf), "a lower-case d denier on the DCF note").toBe(false);
    expect(
      dcf.includes("50-denier polyester (3.2, 3.8), 70-denier nylon (5.0) or 150-denier polyester (5.1, 5.9)"),
      "the DCF backer deniers",
    ).toBe(true);
    expect(
      markdown("ecopak").includes(
        "Like standard X-Pac laminates, ECOPAK has a woven face, diagonal reinforcing yarns and a waterproof film. " +
          "Some styles add a fabric backer.",
      ),
      "ECOPAK's qualified likeness",
    ).toBe(true);
  });
});

describe("the fabric notes after 73@voice-sol r4 and gate r2", () => {
  it("cut the hub's undated research impressions and teaser, and introduce the claim key by what the tags do", () => {
    const hub = markdown("index");
    expect(
      /Bag writing often says the opposite|Every figure links to its source|Abrasion goes the other way/.test(hub),
      "an undated impression, sourcing narration or teaser on the hub",
    ).toBe(false);
    expect(
      missing(hub, [
        "tear than plain weave because several yarns share the load [^31][^32].\n",
        "Weaves with long floats and fewer crossings wear faster.",
        "Claim tags identify who made the claim or how a figure was calculated:",
      ]),
      "the hub's tear finding, abrasion lead or claim key",
    ).toBe(0);
    expect(count(hub, /^- \*\([a-z' ]+\)\*/gm), "claim tag definitions in the key").toBe(6);
  });

  it("date every live source claim the r4 review named (F-1)", () => {
    const compare = markdown("compare");
    expect(
      missing(compare, [
        'On 23 Oct 2026, DP and Challenge listed the Taber abrasion test as "ASTM 3884". Neither specified the ' +
          "Taber wheel, load or end point [^5][^11].",
        "On 23 Oct 2026, Challenge listed higher weights than the shops [^11][^13].",
        // The ULTRA trade-offs point at the tear and abrasion sections instead of repeating their figures (73
        // voice-sol r7).
        "See the published [warp tear](#tear) and [abrasion](#abrasion) figures.",
      ]),
      "a dated Compare listing",
    ).toBe(0);
    expect(/500 cycles each|None of the 3 sheets/.test(compare), "abrasion figures repeated in the trade-offs").toBe(
      false,
    );
    expect(
      /both print abrasion as|DP and Challenge list VX21|Challenge lists higher weights/.test(compare),
      "an undated Compare listing",
    ).toBe(false);
    const xpac = markdown("x-pac");
    expect(
      xpac.includes(
        "**On 23 Oct 2026, DP's RX30 product page and RX line page gave different tear figures** [^13][^36]. DP's " +
          "hyperTEC press release, published on 30 Mar 2026, gave different weights from the product pages [^37][^40].",
      ),
      "the dated X-Pac page disagreement",
    ).toBe(true);
    expect(/DP's own pages disagree|don't match the product pages/.test(xpac), "the undated disagreement").toBe(false);
    const ultra = markdown("ultra");
    expect(
      ultra.includes("Extremtextil listed the first-generation styles as discontinued on 23 Oct 2026 [^7]."),
      "the dated discontinuation",
    ).toBe(true);
    expect(/now lists? (?:the |its )?[^.\n]{1,60}as discontinued/.test(ultra), "an undated discontinuation").toBe(
      false,
    );
  });

  it("give source dates to the day where the sources do (S-3)", () => {
    expect(
      markdown("ultra").includes(
        "On 27 Mar 2022, Miyagi on the Trail published a video of an attempt to destroy a Waymark EVLV Ultra pack.",
      ),
      "the Miyagi video's date",
    ).toBe(true);
    expect(
      markdown("graflyte").includes(
        "On 18 Jan 2024, The Inertia reported ALUULA's claim of 8 times the strength-to-weight ratio of steel, " +
          "based on in-house testing *(maker claim)* [^5]. ALUULA had released no official test data [^5].",
      ),
      "The Inertia's date",
    ).toBe(true);
  });

  it("fold the ULTRA weights note into its calculation and lead the ULTRA comparisons with the figures", () => {
    const ultra = markdown("ultra");
    expect(
      missing(ultra, [
        "roughly 12 g/m² [^21]. Adding 12 g/m² gives 111, 131, 170 and 300 g/m², close to the shop weights for the 3 " +
          "lighter styles *(my calculation)*.",
        "ULTRA 200X has published tear figures of 459 / 592 N and 4,400 Taber cycles. X-Pac VX21 has figures of " +
          "108.5 / 76.5 N and 500 cycles [^3][^16].",
        "**ULTRA 80 X and ULTRA TEN X.** Both have pure-UHMWPE faces, as does [Graflyte](/fabrics/graflyte).",
      ]),
      "an ULTRA calculation or comparison lead",
    ).toBe(0);
    expect(
      /It doesn't explain why|the gap is large on paper|no longer has the only pure-UHMWPE face/.test(ultra),
      "an ULTRA teaser or verdict",
    ).toBe(false);
  });

  it("lead the X-Pac and ECOPAK comparisons with the figures, and give the UX10 ratio as published figures (gate r2 P2)", () => {
    const xpac = markdown("x-pac");
    expect(
      missing(xpac, [
        "**Standard VX21 scores 500 Taber cycles to X21's 900** [^7][^11].",
        "**DP's published tear figures for UX10 are about 2.5 times VX21's in the warp and 2.9 times in the fill, at " +
          "less than half the weight** *(my calculation)*. DP gave no tear test method for standard VX21 on 23 Oct 2026.",
      ]),
      "an X-Pac comparison lead",
    ).toBe(0);
    expect(
      /Abrasion goes the other way|get far more tear strength per gram/.test(xpac),
      "an X-Pac teaser or matched-test claim",
    ).toBe(false);
    const ecopak = markdown("ecopak");
    expect(
      missing(ecopak, [
        "Challenge's 2021 features sheet pairs EPX with a woven backing and EPLX with a film backing [^8].",
        "[^3][^19].\n\nOn 23 Oct 2026, neither maker gave the Taber wheel or load.",
      ]),
      "ECOPAK's named sheet or dated method lead",
    ).toBe(0);
    expect(/That tear gap proves little|\. Its 2021 features sheet/.test(ecopak), "an ECOPAK teaser or pronoun").toBe(
      false,
    );
  });

  it("attribute each Graflyte layer and film description to its source once", () => {
    const graflyte = markdown("graflyte");
    expect(
      graflyte.includes(
        "without glue or a polyester layer. Nashville Pack describes 2 layers and a polyethylene film [^4][^9]. " +
          "Arc'teryx describes 3 layers [^10]. Durston specifies a UHMWPE film [^8]. As of 23 Oct 2026, ALUULA had " +
          "published no Graflyte layup.",
      ),
      "the attributed construction",
    ).toBe(true);
    expect(
      /vary across the descriptions above|three-layer construction|two layers, a 100% UHMWPE face/.test(graflyte),
      "a construction detail left vague or repeated",
    ).toBe(false);
  });
});

describe("the fabric notes after 73@voice-sol r9", () => {
  it("date each standalone source statement the r9 review named", () => {
    const dated = [
      [
        "compare",
        "On 23 Oct 2026, Ennis listed 329 g/m² with a PU coat. Rockywoods listed 381 g/m² and did not specify the coating.",
      ],
      ["graflyte", 'On 23 Oct 2026, ALUULA\'s image filename for grade 97 contained "V98" [^7].'],
      ["ultra", "On 23 Oct 2026, Challenge's site listed neither style [^33][^34]."],
      ["x-pac", "On 23 Oct 2026, DP gave no tear method for them [^39]."],
      ["x-pac", "On 23 Oct 2026, DP described X-Pac as a pack fabric developed using its sailcloth technology [^14]."],
      [
        "graflyte",
        'On 23 Oct 2026, ALUULA\'s technology page said "the majority" of its fabrics were 100% polyethylene',
      ],
    ] as const;
    expect(dated.filter(([id, line]) => !markdown(id).includes(line)).length, "an undated source statement").toBe(0);
    expect(
      /Challenge's site listed neither \[|\. DP gave no tear method \[|image file for its 97/.test(
        markdown("ultra") + markdown("x-pac") + markdown("graflyte"),
      ),
      "an old undated source statement",
    ).toBe(false);
  });

  it("tie the abrasion comparison rule to its link and drop the repeated claims", () => {
    const compare = markdown("compare");
    expect(
      compare.includes(
        "Neither specified the Taber wheel, load or end point [^5][^11]. A [direct abrasion comparison](/fabrics#abrasion) " +
          "requires matching test settings [^32].",
      ),
      "the abrasion rule",
    ).toBe(true);
    expect(
      /Taber requires matching|differ by several times|Fill tear ranks/.test(compare),
      "an old abrasion or tear line",
    ).toBe(false);
    const polyester = markdown("polyester");
    expect(count(polyester, /costs less and wears/g), "the 1680D claim stated more than once").toBe(1);
    expect(
      polyester.includes(
        "In Carryology on 23 Apr 2019, an EVERGOODS co-founder said polyester resists UV and takes up almost no water " +
          "*(maker claim)* [^8].",
      ),
      "the dated, attributed UV and water claim",
    ).toBe(true);
  });
});

describe("the fabric notes after 73@voice-sol r10", () => {
  it("say what the delamination threads give instead of a bare verdict, and attribute each maker figure", () => {
    const index = markdown("index");
    expect(
      index.includes(
        "The 2017 X-Pac forum thread and the 2023 ULTRA forum threads give individual accounts and no failure rate " +
          "[^72][^73][^74].",
      ),
      "the delamination-threads line",
    ).toBe(true);
    expect(/Nobody has published a rate|tears? harder/.test(index), "an old hub verdict").toBe(false);
    expect(
      markdown("ecopak").includes(
        "Challenge lists EPX200 tear at 147 / 154 N under ASTM D2261. DP lists VX21 at 108.5 / 76.5 N and gave no tear " +
          "method on 23 Oct 2026 [^3][^19].",
      ),
      "the attributed EPX200 and VX21 tear figures",
    ).toBe(true);
    expect(
      markdown("x-pac").includes("ULTRA 200X weighs 155 g/m² and lists 459 / 592 N under ASTM D2261."),
      "the ULTRA 200X tear figures",
    ).toBe(true);
    expect(
      markdown("dcf").includes('On 23 Oct 2026, Ripstop by the Roll sold Hybrid 3.2 as "2.92 oz Hybrid".'),
      "the dated shop listing",
    ).toBe(true);
  });

  it("name the link target, the source of each opinion and the maker on first use", () => {
    expect(
      markdown("graflyte").includes("[ALUULA catalogue numbers and family names](#names)"),
      "the descriptive names link",
    ).toBe(true);
    expect(/\[Names\]\(#names\)/.test(markdown("graflyte")), "the bare names link").toBe(false);
    const compare = markdown("compare");
    expect(
      compare.includes("found ULTRA's abrasion resistance unimpressive next to plain CORDURA"),
      "the owner's finding",
    ).toBe(true);
    expect(
      /wasn't impressed|less keen|A few notes from people/.test(compare + markdown("ultra") + markdown("x-pac")),
      "an old vague line",
    ).toBe(false);
    expect(
      ["ecopak", "ultra"].filter(
        (id) => !/^ULTRA is Challenge Outdoor's|^ECOPAK is Challenge Outdoor's/m.test(markdown(id)),
      ).length,
      "a lede naming Challenge before introducing it",
    ).toBe(0);
  });
});

describe("this file's own log safety (73@security-sol r1 P1)", () => {
  const marker = "SYNTHETIC PRIVATE NOTE TEXT";

  it("refuses a note reached through a link, without the target's text in the error", () => {
    const root = mkdtempSync(join(tmpdir(), "fabric-links-"));
    try {
      mkdirSync(join(root, "content", "materials", "articles"), { recursive: true });
      writeFileSync(join(root, "outside.md"), `${marker}\n`);
      symlinkSync(join(root, "outside.md"), join(root, "content", "materials", "articles", "linked.md"));
      let code: string | undefined;
      let leaked = true;
      try {
        inputReader(root, "content/materials/articles").read("linked.md");
      } catch (error) {
        code = error instanceof RepoInputError ? error.code : undefined;
        leaked = String(error).includes(marker);
      }
      expect(code === "link", "the guarded reader refuses a linked note").toBe(true);
      expect(leaked, "the refusal carries the target's text").toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("fails a house-style assertion without the note's text in the failure", () => {
    const note = `An ordinary catalogue line.\n${marker}\nAnother line.`;
    let failure: unknown;
    try {
      expect(note.includes("A required phrase"), "a required phrase").toBe(true);
    } catch (error) {
      failure = error;
    }
    const shown = failure as { message?: unknown; actual?: unknown; expected?: unknown } | undefined;
    expect(failure !== undefined, "the house-style assertion fails").toBe(true);
    expect(
      [shown?.message, shown?.actual, shown?.expected].some((part) => String(part).includes(marker)),
      "the failure carries the note's text",
    ).toBe(false);
  });

  it("asserts only booleans and counts, and reads no file except through the guarded reader", () => {
    const source = inputReader(repo, "apps/web/test").read("fabric-links.test.ts");
    // A string matcher prints its subject on failure; a raw read follows links the guarded reader refuses.
    const stringMatchers = count(
      source,
      /\.(?:not\.)?to(?:Contain|Match|Equal|StrictEqual|HaveLength|MatchObject|MatchSnapshot|MatchInlineSnapshot)\(/g,
    );
    expect(stringMatchers, "string or structure matchers in fabric-links.test.ts").toBe(0);
    const values = [...source.matchAll(/\.toBe\(\s*([^()]*?)\s*,?\s*\)/g)].map((m) => m[1] ?? "");
    expect(values.filter((v) => !/^(?:true|false|\d+)$/.test(v)).length, "toBe values other than a literal").toBe(0);
    expect(values.length > 40, "the toBe scan found the file's assertions").toBe(true);
    expect(/\bread[F]ileSync\b|\bread[F]ile\(|Bun\.[f]ile\(/.test(source), "a raw file read").toBe(false);
  });
});
