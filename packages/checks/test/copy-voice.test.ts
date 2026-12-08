import { describe, expect, it } from "vitest";
import type { VoiceSteps } from "../../deploy/src/copy-voice.ts";
import {
  COPY_VOICE_RULES,
  findingSteps,
  findProcessVoice,
  gateSteps,
  hasProcessVoice,
  readerText,
  readingSteps,
  scanSiteCopy,
  siteCopyFailures,
} from "../../deploy/src/copy-voice.ts";
import { MAX_FILE_BYTES } from "../../deploy/src/seal.ts";
import { makeTree, unboundedQuantifiers } from "./helpers.ts";

/** A synthetic built page: the body as given, inside the shell every page has. */
const page = (body: string): string =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Example</title></head><body><main>${body}</main></body></html>`;

const phrases = (html: string): string[] => findProcessVoice(html).map((f) => f.phrase);

/**
 * The only unbounded quantifiers the rules may use, by rule id: each repeats a character class that the text after it
 * cannot also match, so the engine never backtracks across the line. The step counts (`VoiceSteps`) bound the scan
 * only while every pattern stays linear like this.
 */
const LINEAR_QUANTIFIERS: Readonly<Record<string, readonly string[]>> = {
  "could-not-find": ["\\w*"],
  "sources-agree": ["\\d+"],
};

/** Every unbounded quantifier in `rules` outside `LINEAR_QUANTIFIERS`, as `<id>: <quantifier>`. */
const unlistedQuantifiers = (rules: readonly { id: string; pattern: RegExp }[]): string[] =>
  rules.flatMap((rule) =>
    unboundedQuantifiers(rule.pattern.source)
      .filter((quantifier) => !(LINEAR_QUANTIFIERS[rule.id] ?? []).includes(quantifier))
      .map((quantifier) => `${rule.id}: ${quantifier}`),
  );

describe("COPY_VOICE_RULES", () => {
  it("names the checking and table-selection rules with their own ids", () => {
    const ids = COPY_VOICE_RULES.map((rule) => rule.id);
    expect(ids).toContain("every-number-checked");
    expect(ids).toContain("so-tables-list");
  });

  it("leaves the reworded fabric-note lines that replaced the selection narration alone (73@voice-sol r1)", () => {
    expect(
      phrases(
        page(
          "<p>Fabric weight is comparable across test methods. DP specifications by style. Like every glued laminate, " +
            "it can delaminate. Thanks to u/strandedvariable for the r/ManyBaggers series. Two sources disagree on " +
            "weight. The figures are DP specifications. Almost everything known about it is in the deck.</p>",
        ),
      ),
    ).toEqual([]);
  });

  it("leaves the reworded fabric-note lines that replaced the r2 selection narration alone (73@voice-sol r2)", () => {
    expect(
      phrases(
        page(
          "<p>A fabric's construction shapes how it behaves. Textile standards treat coated and laminated fabrics " +
            "separately from plain weaves. Venom uses different test methods from Challenge ULTRA and DP's X-Pac, so " +
            "their results aren't directly comparable. Challenge uses one-word style names. Bag makers generally write " +
            "them with a space, as in ULTRA 200X. The weights above 200 g/m² are for the X styles. I write, and so do " +
            "they.</p>",
        ),
      ),
    ).toEqual([]);
  });

  it("leaves the reworded fabric-note lines that replaced the r12 ranking and check narration alone (73@voice-sol r12)", () => {
    expect(
      phrases(
        page(
          "<p>DCF Composite Fabric 1.3 weighs 43 g/m². Dimension-Polyant lists X-Pac UX10 at 85 g/m² on its product " +
            "page. The fabrics listed below are laminates. On 23 Oct 2026, Dyneema's Fabric Finder gave no abrasion " +
            "figures for its composites. There's nothing to add. Check the seams against the light.</p>",
        ),
      ),
    ).toEqual([]);
  });

  it("leaves the nylon table's plain unit line that replaced the r13 conversion narration alone (73@voice-sol r13)", () => {
    expect(
      phrases(
        page(
          "<p>Fabric weights are in g/m². One oz/yd² equals about 33.9 g/m². That's what the shop printed on the " +
            "label.</p>",
        ),
      ),
    ).toEqual([]);
  });

  it("leaves the reworded fabric-note lines that replaced the r14 page search and domain detour alone (73@voice-sol r14)", () => {
    expect(
      phrases(
        page(
          '<p>On 23 Oct 2026, Challenge\'s media page listed an "EPL Ultra" launch video. No test method is given. ' +
            "The page lists no weight. The shop page mentions no test method. On 23 Oct 2026, the unhyphenated domain was listed for sale. Mind the hyphen " +
            "in X-Pac.</p>",
        ),
      ),
    ).toEqual([]);
  });

  it("leaves the fabric hub's plain sourcing line and a table that lists alone", () => {
    expect(phrases(page("<p>Every figure links to its source. The comparison tables list weight first.</p>"))).toEqual(
      [],
    );
  });

  it("leaves a level below or above a figure, and a chart's pointer to its table, alone (task 101)", () => {
    const html = page(
      "<p>Coated CORDURA's 1,000 mm is far below what sitting in a puddle applies. Its weight is below 100 g/m². " +
        "The numbers fall below Durlyte's range. The comparison table below lists every version. " +
        "The X-Pac lines below 200 g/m² have no scrim. The size table gives the back length. Extremtextil cites the same standard.</p>",
    );
    expect(findProcessVoice(html)).toEqual([]);
  });

  it("gives each rule a distinct fixed id that a report can print", () => {
    const ids = COPY_VOICE_RULES.map((rule) => rule.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z]+(?:-[a-z]+)*$/);
    expect(ids).not.toContain("unread");
  });

  it("keeps every pattern linear: no unbounded quantifier but the two listed ones (settle-r1 F1)", () => {
    expect(unlistedQuantifiers(COPY_VOICE_RULES)).toEqual([]);
    const pattern = (id: string): string => COPY_VOICE_RULES.find((rule) => rule.id === id)?.pattern.source ?? "";
    expect(unboundedQuantifiers(pattern("could-not-find"))).toEqual(["\\w*"]);
    expect(pattern("could-not-find").endsWith("\\w*")).toBe(true);
    expect(unboundedQuantifiers(pattern("sources-agree"))).toEqual(["\\d+"]);
    // Pinned as reviewed: any change to either pattern (such as the `\b` before `\d+` going) needs a fresh review.
    expect(pattern("could-not-find")).toBe(
      String.raw`\b(?:I|we) (?:couldn't|could not|didn't|did not|haven't|have not|can't|cannot) (?:find|found|confirm|open|see|locate)\w*`,
    );
    expect(pattern("sources-agree")).toBe(
      String.raw`\b(?:one|two|three|four|five|six|seven|eight|nine|ten|\d+) (?:(?:owner )?reviews?|reviewers|owners|sources)(?: and owners)? agree`,
    );
  });

  it("refuses a rule that repeats an atom without a bound, as the line scan would then backtrack", () => {
    expect(
      unlistedQuantifiers([
        ...COPY_VOICE_RULES,
        { id: "found-nothing-later", pattern: /\bI found\b.*\bnothing\b/i },
        { id: "data-agree", pattern: /\bdata\b[^!?\n]*\bagree/i },
        { id: "lazy-plus", pattern: /\bmy (?:own )+?call\b/i },
        { id: "open-range", pattern: /\bI\s{1,}found\b/i },
        // A listed quantifier is allowed only in the rule it is listed for.
        { id: "moved-word", pattern: /\w*\bleft out\b/i },
      ]),
    ).toEqual([
      "found-nothing-later: .*",
      "data-agree: [^!?\\n]*",
      "lazy-plus: (?:own )+",
      "open-range: \\s{1,}",
      "moved-word: \\w*",
    ]);
  });

  it("reads escaped and class characters as literals and leaves bounded repeats alone", () => {
    expect(unboundedQuantifiers(/\*\+[*+{]a?b{2}c{1,60}[^.!?\n]{1,60}/.source)).toEqual([]);
  });
});

describe("findProcessVoice: research and selection narration in body text fails", () => {
  it.each([
    ["Left out: Example Absent Pack.", "Left out"],
    ["We are leaving them out for now.", "leaving them out"],
    ["I couldn't find a care page.", "I couldn't find"],
    ["I could not confirm the year.", "I could not confirm"],
    ["I didn't see it at that shop.", "I didn't see"],
    ["I haven't confirmed it on the maker's site.", "I haven't confirmed"],
    ["I cannot locate the patent.", "I cannot locate"],
    ["I found no owner reports.", "I found no"],
    ["I found nothing on noise.", "I found nothing"],
    ["Most were sold out when I checked.", "when I checked"],
    ["My search wasn't exhaustive.", "My search"],
    ["The list is not exhaustive.", "not exhaustive"],
    ['So treat that as "not found".', 'treat that as "not found'],
    ["Which fabrics count is my call.", "my call"],
    ["As I get to review bags myself, more follow.", "As I get to"],
    ["I'll add my own reviews.", "I'll add"],
    ["We will add more builds.", "We will add"],
    ["If ALUULA or a partner publishes a data sheet, it goes in.", "it goes in"],
    ["When a maker publishes figures, they go in.", "they go in"],
    ["If a lab publishes results, it goes into the chart.", "it goes into the chart"],
    ["A data sheet will be added later.", "will be added"],
    ["There is no sign that a new build exists.", "no sign that"],
    ["We looked everywhere for it.", "We looked everywhere"],
    ["I searched for a data sheet.", "I searched for"],
    ["Four reviewers and owners agree.", "Four reviewers and owners agree"],
    ["Three owner reviews agree.", "Three owner reviews agree"],
    ["2 owner reviews agree on the strap.", "2 owner reviews agree"],
    ["One owner review agrees.", "One owner review agree"],
    ["three reviews agree", "three reviews agree"],
    ["12 sources agree on this.", "12 sources agree"],
    ["Challenge's page is the better bet, but I can't be sure from an undated page.", "I can't be sure"],
    ["That may be an earlier or custom build. I can't tell.", "I can't tell"],
    ["I cant tell which is newer.", "I cant tell"],
    ["I cannot be sure of the year.", "I cannot be sure"],
    ["I haven't found a care page.", "I haven't found"],
    ["I have not found one.", "I have not found"],
    ["We couldn't find it.", "We couldn't find"],
    ["Hyosung's own pages that I could reach don't say.", "that I could reach"],
    ["Challenge lists the same tear for each TX style as for its X, so only X is shown.", "so only X is shown"],
    ["For 1680D, the maker opinion cited here is consistent.", "maker opinion cited here is consistent"],
    ["The sources cited here are consistent on price.", "sources cited here are consistent"],
    ["The numbers on this page come from shops.", "The numbers on this page come from"],
    ["Figures on this page come from data sheets.", "Figures on this page come from"],
    ["I opened each one on 23 Oct 2026.", "I opened each"],
    ["I checked every source again.", "I checked every"],
    ["It was sold out on 23 October 2026.", "23 October 2026"],
    ["Avient bought it on 1 September 2022.", "1 September 2022"],
    ["Every number was checked against the cited sources.", "Every number was checked against"],
    ["Every figure was checked against its data sheet.", "Every figure was checked against"],
    ["Every claim was checked against a source.", "Every claim was checked against"],
    ["No method is given, so the comparison tables list it by weight only.", "so the comparison tables list"],
    ["So the comparison table shows its weight.", "So the comparison table shows"],
    ['ALUULA publishes no figures, so its other cells read "not published".', "so its other cells read"],
    // 73@voice-sol r1: how a table, a note's figures or its topics were assembled.
    ["After that, fabrics share a table only where their tests match.", "fabrics share a table only where"],
    ["Where two sources disagree, both are shown.", "Where two sources disagree, both are shown"],
    [
      "The deck names no method, so almost everything known comes from the brands.",
      "so almost everything known comes from",
    ],
    ["The figures are DP's own, from each style's page.", "The figures are DP's own, from"],
    ["That’s covered once, for all laminates, on the hub.", "That's covered once, for all"],
    ["His series gave these notes their topic outline.", "gave these notes their topic outline"],
    ["A series that gave the notes their topic outline.", "gave the notes their topic outline"],
    // 73@voice-sol r2: why the hub groups fabrics as it does, where a table's figures can sit, whose spelling is used.
    ["These pages sort bag fabrics by how they're put together.", "These pages sort bag fabrics"],
    ["The grouping is mine, but the standards agree.", "The grouping is mine"],
    [
      "So none of these numbers can sit in the same column as ULTRA's.",
      "none of these numbers can sit in the same column",
    ],
    ["None of these results can sit in the same column.", "None of these results can sit in the same column"],
    ["The weights above come from partner brands.", "The weights above come from"],
    ["The figures above were taken from shop pages.", "The figures above were taken from"],
    ["Most bag makers write ULTRA 200X, and so do I.", "write ULTRA 200X, and so do I"],
    ["Shops spell it X-Pac, and so do I.", "spell it X-Pac, and so do I"],
    // 73@voice-sol r3: a page's own conventions, how the comparison page and a worked table were put together.
    ["These pages call it water uptake in normal air.", "These pages call it"],
    ["Where a fabric note covers a term in full, its entry links there.", "Where a fabric note covers a term in full"],
    ["The comparison page groups every fabric by its test.", "The comparison page groups every fabric"],
    ["The comparison page sets all the hyperTEC styles against ULTRA.", "The comparison page sets all the"],
    ["The first three rows are my arithmetic.", "The first three rows are my arithmetic"],
    ["The first 3 rows are my arithmetic.", "The first 3 rows are my arithmetic"],
    // 73@voice-sol r11: where the page files each fabric.
    [
      "ULTRA, DCF and Graflyte have their own pages; Venom is covered below.",
      "have their own pages; Venom is covered below",
    ],
    ["Both have their own page. The rest is covered below.", "have their own page. The rest is covered below"],
    // 73@voice-sol r12: a ranking within the page's own list, and a check narrated as having nothing to check.
    ["DCF is the lightest fabric listed, at 43 g/m².", "the lightest fabric listed"],
    ["Among the pack-weight fabrics listed, UX10 is the lightest.", "Among the pack-weight fabrics listed"],
    [
      "Dyneema publishes no abrasion figures, so there's nothing to check them against.",
      "so there's nothing to check them against",
    ],
    ["So there’s nothing to check the claim against.", "So there's nothing to check the claim against"],
    ["There are no figures, so there is nothing to check against.", "so there is nothing to check against"],
    // 73@voice-sol r13: a table's units narrated as converted from what the shop printed.
    [
      "Shop listings; g/m² converted from oz/yd² where that's what the shop printed.",
      "where that's what the shop printed",
    ],
    ["Converted where that’s what the maker printed.", "where that's what the maker printed"],
    ["Rounded where that is what the source printed.", "where that is what the source printed"],
    // 73@voice-sol r14: a search across a site's pages, and a detour into how a source was reached.
    ["On the same day, no Challenge page listed an EPL style.", "no Challenge page listed"],
    ["No page lists the weight.", "No page lists"],
    ["No maker's product pages mention a test method.", "No maker's product pages mention"],
    ["No Challenge pages listed it.", "No Challenge pages listed"],
    ["Watch for the hyphen: the other domain is for sale.", "Watch for the hyphen"],
    // Task 101: the page describing its own tables, lists and citations.
    ["The tables give the methods where they're stated.", "The tables give"],
    ["The comparison tables give its weight.", "The comparison tables give"],
    ["The table shows both.", "The table shows"],
    ["On 23 Oct 2026, the range included X3, X4 and the lines below.", "lines below"],
    ["The pairing below is my reading of the weights.", "pairing below"],
    ["The references below include launch coverage.", "references below"],
    ["For more on these bags, go to the sites below.", "sites below"],
    ["Names below matches the numbers to the families.", "Names below"],
    ["The main page's sources are below.", "are below"],
    ["The formula is below; the rest is simple.", "is below"],
    ["Catalogue numbers and family names are matched below.", "are matched below"],
    ["The weight is given below.", "is given below"],
    ["Both faces are shown below, with the backer.", "are shown below"],
    ["More on these below.", "More on these below"],
    ["More on this below.", "More on this below"],
    ["There's more on that below.", "more on that below"],
    ["There's more on it below.", "more on it below"],
    ["Below are those parts.", "Below are"],
    ["A bag fabric has 4 parts. Below is each one.", "Below is"],
    ["The cited fibre makers call it UV-resistant.", "The cited"],
    ["The article cited here gives no method.", "cited here"],
    ["The piece cited under 1680D polyester credits its UV resistance.", "cited under"],
    ["The test cited above used a slit.", "cited above"],
    ["The test cited below used a slit.", "cited below"],
  ])("%j fails on %j", (sentence, phrase) => {
    expect(phrases(page(`<p>${sentence}</p>`))).toEqual([phrase]);
  });

  it("reports the matched phrase and the sentence it sits in, not the whole paragraph", () => {
    const html = page("<p>Spot clean only. Most were sold out when I checked, at $26 a yard. Prices change.</p>");
    expect(findProcessVoice(html)).toEqual([
      {
        rule: "when-i-checked",
        phrase: "when I checked",
        sentence: "Most were sold out when I checked, at $26 a yard.",
      },
    ]);
  });

  it("folds typographic apostrophes and quotes, written or as character references, before matching", () => {
    expect(phrases(page("<p>I couldn’t find it.</p>"))).toEqual(["I couldn't find"]);
    expect(phrases(page("<p>I couldn&#8217;t find it.</p>"))).toEqual(["I couldn't find"]);
    expect(phrases(page("<p>I couldn&#x2019;t find it.</p>"))).toEqual(["I couldn't find"]);
    expect(phrases(page("<p>I couldn&rsquo;t find it.</p>"))).toEqual(["I couldn't find"]);
    expect(phrases(page("<p>I&#39;ll add more.</p>"))).toEqual(["I'll add"]);
    expect(phrases(page("<p>Treat this as “not found”.</p>"))).toEqual(['Treat this as "not found']);
  });

  it("reads a phrase split by inline markup or line breaks as the reader does", () => {
    expect(phrases(page("<p>I <em>found</em>\n  no data.</p>"))).toEqual(["I found no"]);
    expect(phrases(page('<p><b>Left</b> out: <a href="/fabrics">a pack</a>.</p>'))).toEqual(["Left out"]);
  });

  it("does not join text across blocks into a phrase", () => {
    expect(phrases(page("<h2>Left</h2><p>out in the rain, the bag stays dry.</p>"))).toEqual([]);
  });

  it.each([
    ["label", "<label>Sort</label><span>my call</span>"],
    ["button", "<button>Sort</button><span>my call</span>"],
    ["legend", "<fieldset><legend>Sort</legend><span>my call</span></fieldset>"],
    ["option", "<select><option>Sort</option><option>my call</option></select>"],
    ["SVG text", "<svg><text>Sort</text><text>my call</text></svg>"],
    ["SVG desc", "<svg><desc>Sort</desc><text>my call</text></svg>"],
  ])("does not glue %s text to the text beside it, so a phrase starting an element is read", (_, body) => {
    expect(phrases(page(body))).toEqual(["my call"]);
  });

  it("keeps control and SVG text on lines of their own in the reader text", () => {
    expect(readerText(page("<label>Sort</label><span>my call</span>"))).toBe("Example\nSort\nmy call");
  });

  it("reads a phrase in an internal link: only outbound citation links are exempt", () => {
    expect(phrases(page('<p><a href="/about">I found no sign</a> of it.</p>'))).toEqual(["I found no"]);
  });

  it("ignores scripts, styles and comments", () => {
    const html = page(
      '<script>var s = "I found no";</script><style>.x::after{content:"left out"}</style><!-- my call --><p>Clean.</p>',
    );
    expect(findProcessVoice(html)).toEqual([]);
  });

  it("reads what a script inside a <!-- does not hide: the rest of the page after the script", () => {
    expect(phrases(page('<p>ok</p><script>var a = "<!--";</script><p>I found no data.</p>'))).toEqual(["I found no"]);
    expect(phrases(page("<p>ok</p><style>/* <!-- */ .x{}</style><p>I found no data.</p>"))).toEqual(["I found no"]);
    expect(phrases(page('<script>var a = "<p>";</SCRIPT ><p>I found no data.</p>'))).toEqual(["I found no"]);
  });

  it("reads noscript text, which readers without scripts see", () => {
    expect(phrases(page("<noscript><p>I found no data.</p></noscript>"))).toEqual(["I found no"]);
  });

  it("checks the page title too", () => {
    expect(phrases("<!doctype html><title>Left out bags</title><p>Clean.</p>")).toEqual(["Left out"]);
  });

  it("leaves plain statements of fact alone", () => {
    const html = page(
      "<p>Challenge's FAQ gives no care guidance. Most colours were sold out on 23 Oct 2026. Owner reviews agree " +
        "the strap is short. The cleft outline shows. My calculation, not the maker's. Only X is shown in grey. " +
        "The sources are listed below. I opened the bag on 4 May 2026. The figures come from Challenge [^1]. " +
        "Every figure on this page links to one of these. Dates are the page's own where it shows one. " +
        "It will go in the overhead compartment.</p>",
    );
    expect(findProcessVoice(html)).toEqual([]);
  });
});

it("leaves telling and certainty that are not the writer's doubt alone", () => {
  const html = page("<p>You can tell the builds apart by the seams. Owners say they can be sure of the fit.</p>");
  expect(findProcessVoice(html)).toEqual([]);
});

describe("findProcessVoice: other people's words in citations pass", () => {
  it("exempts the same phrase inside an outbound link marked as a citation title", () => {
    const html = page(
      '<p>Light for its size.<span class="sup"><a class="ext" data-cite="" href="https://reviews.example.com/a">' +
        "Four reviewers agree: I couldn't find a lighter bag</a></span></p>",
    );
    expect(findProcessVoice(html)).toEqual([]);
  });

  it("exempts the links in a reference list and a numbered source list, but reads the site's text beside them", () => {
    const html = page(
      '<ul class="refs"><li><a data-cite="" href="https://video.example.com/1">Video</a>: When I checked the lightest bag</li></ul>' +
        '<ol class="srclist"><li id="src-1"><a data-cite="" href="https://example.org/x">I found no better pack</a> — undated</li>' +
        "<li><ol><li>nested, still my call</li></ol> and after the nested list, left out</li></ol>",
    );
    // The linked titles are other people's words; the notes around them are the site's own and are checked.
    expect(phrases(html)).toEqual(["When I checked", "my call", "left out"]);
  });

  it("reads the text after an exempt element again", () => {
    const html = page(
      '<ol class="srclist"><li>Fine</li></ol><p>I found no data.</p><p><a data-cite="" href="https://example.net/">t</a> left out</p>',
    );
    expect(phrases(html)).toEqual(["I found no", "left out"]);
  });
});

describe("readerText", () => {
  it("decodes references, keeps blocks on their own lines and drops exempt elements", () => {
    expect(
      readerText(
        page('<h1>A &amp; B</h1><p>One<br>two <a data-cite="" href="https://example.com/">cited</a> three</p>'),
      ),
    ).toBe("Example\nA & B\nOne\ntwo three");
  });
});

describe("scanSiteCopy", () => {
  it("reports each built page's findings by its path, and counts the pages it read", () => {
    const tree = makeTree({
      "index.html": page("<p>Clean.</p>"),
      "fabrics/ultra.html": page("<p>I found no care guidance.</p>"),
      "assets/notes.txt": "I found no care guidance.",
      "fabrics/figures/a.svg": "<svg><text>my call</text></svg>",
    });
    try {
      expect(scanSiteCopy(tree.root)).toEqual({
        pages: 2,
        findings: [
          {
            file: "fabrics/ultra.html",
            rule: "found-none",
            phrase: "I found no",
            sentence: "I found no care guidance.",
          },
        ],
        omitted: 0,
        unread: [],
      });
    } finally {
      tree.cleanup();
    }
  });

  it("lists the failing pages without their text in the gate's form, stopping at each page's first match", () => {
    const tree = makeTree({
      "index.html": page("<p>Clean.</p>"),
      "fabrics/ultra.html": page("<p>I found no care guidance. My call.</p>"),
      "broken.html": page("<p>ok</p><!-- never closed"),
    });
    try {
      expect(siteCopyFailures(tree.root)).toEqual({
        pages: 3,
        failing: ["fabrics/ultra.html"],
        unread: ["broken.html"],
      });
    } finally {
      tree.cleanup();
    }
  });

  it("reads no page in a folder with none, so a caller can refuse an empty build", () => {
    const tree = makeTree({ "a.txt": "x" });
    try {
      expect(scanSiteCopy(tree.root)).toEqual({ pages: 0, findings: [], omitted: 0, unread: [] });
    } finally {
      tree.cleanup();
    }
  });
});

describe("scanSiteCopy and pages it cannot read", () => {
  it.each([
    [
      "a citation link that never closes",
      '<p><a data-cite="" href="https://example.com/x">Review<p>I found no data.</p>',
    ],
    ["a script that never closes", "<p>ok</p><script>var a = 1;<p>I found no data.</p>"],
    ["a comment that never closes", "<p>ok</p><!-- note <p>I found no data.</p>"],
  ])("lists a page with %s as unread, so the check fails instead of passing the rest unread", (_, body) => {
    const tree = makeTree({ "index.html": page("<p>Clean.</p>"), "broken.html": page(body) });
    try {
      expect(scanSiteCopy(tree.root)).toEqual({ pages: 2, findings: [], omitted: 0, unread: ["broken.html"] });
    } finally {
      tree.cleanup();
    }
  });

  it("lists a built page it cannot read (a link), so the check fails instead of passing it unread", async () => {
    const { symlinkSync } = await import("node:fs");
    const { join } = await import("node:path");
    const tree = makeTree({ "index.html": page("<p>Clean.</p>"), "real.txt": "I found no data." });
    try {
      symlinkSync(join(tree.root, "real.txt"), join(tree.root, "linked.html"));
      expect(scanSiteCopy(tree.root)).toEqual({ pages: 1, findings: [], omitted: 0, unread: ["linked.html"] });
    } finally {
      tree.cleanup();
    }
  });

  it("enforces the seal's entry-count, per-file and total-byte caps before reading pages (security-sol P2)", () => {
    const clean = page("<p>Clean.</p>");
    const big = page(`<p>${"a".repeat(500)}</p>`);
    const tree = makeTree({
      "a.html": clean,
      "b.html": clean,
      "big.html": big,
    });
    try {
      // Entry-count cap stops the walk before any page is read.
      expect(scanSiteCopy(tree.root, { maxFiles: 2 })).toEqual({ pages: 0, findings: [], omitted: 0, unread: ["."] });
      expect(siteCopyFailures(tree.root, { maxFiles: 2 })).toEqual({ pages: 0, failing: [], unread: ["."] });
      // Per-file cap refuses the oversized page unread while still scanning pages under the cap.
      expect(scanSiteCopy(tree.root, { maxFileBytes: 200 })).toEqual({
        pages: 2,
        findings: [],
        omitted: 0,
        unread: ["big.html"],
      });
      expect(siteCopyFailures(tree.root, { maxFileBytes: 200 })).toEqual({
        pages: 2,
        failing: [],
        unread: ["big.html"],
      });
      // Total-byte cap refuses the build before reading any page.
      expect(scanSiteCopy(tree.root, { maxTotalBytes: 300 })).toEqual({
        pages: 0,
        findings: [],
        omitted: 0,
        unread: ["."],
      });
      expect(siteCopyFailures(tree.root, { maxTotalBytes: 300 })).toEqual({ pages: 0, failing: [], unread: ["."] });
    } finally {
      tree.cleanup();
    }
    // Default per-file cap matches the seal's MAX_FILE_BYTES without any override.
    const huge = makeTree({ "huge.html": page(`<p>${"x".repeat(MAX_FILE_BYTES + 1)}</p>`) });
    try {
      expect(scanSiteCopy(huge.root)).toEqual({ pages: 0, findings: [], omitted: 0, unread: ["huge.html"] });
      expect(siteCopyFailures(huge.root)).toEqual({ pages: 0, failing: [], unread: ["huge.html"] });
    } finally {
      huge.cleanup();
    }
  });
});

describe("a malformed page is read in one forward pass and reported unread (security review r5, P2)", () => {
  /** Under the seal's 2 MiB limit, which accepts any UTF-8 page with a doctype: the page ends in `tail` repeated. */
  const REPEATS = 20_000;
  const head = "<!doctype html><title>Example</title><p>I found no data.</p>";

  it.each([
    ["tag starts with no `>` after them", `${head}${"<a ".repeat(REPEATS)}`],
    ["a quoted value that never closes", `${head}<a title="x ${"<a ".repeat(REPEATS)}`],
    ["declarations with no `>` after them", `${head}${"<!x ".repeat(REPEATS)}`],
    ["a script whose end tags never finish", `${head}<script>${"</script ".repeat(REPEATS)}`],
  ])("a page ending in %s is unread, and reading it examines each character a bounded number of times", (_, html) => {
    expect(readingSteps(html)).toBeLessThanOrEqual(4 * html.length);
    expect(readerText(html)).toBe("");
    expect(findProcessVoice(html)).toEqual([]);
    const tree = makeTree({ "index.html": page("<p>Clean.</p>"), "broken.html": html });
    try {
      expect(siteCopyFailures(tree.root)).toEqual({ pages: 2, failing: [], unread: ["broken.html"] });
    } finally {
      tree.cleanup();
    }
  });

  it("reads a large well-formed page within the same bound", () => {
    const html = page(`<p class="x" title='a > b'>I found no data. <b>Bold</b> text.</p>`.repeat(REPEATS));
    expect(readingSteps(html)).toBeLessThanOrEqual(4 * html.length);
    expect(findProcessVoice(html)).toHaveLength(REPEATS);
  });
});

describe("findProcessVoice: text readers meet in attributes and the page description", () => {
  it("reads aria-label, title and alt values and the meta description", () => {
    const html =
      '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Example</title>' +
      '<meta name="description" content="Bags in one list. Which fabrics count is my call."></head><body><main>' +
      '<section aria-label="Chart, left out of print"><img alt="When I checked the front" src="/a.svg">' +
      '<span title="I found no figure">x</span></section></main></body></html>';
    expect(phrases(html)).toEqual(["my call", "left out", "When I checked", "I found no"]);
  });

  it("reads placeholder values and the og:description", () => {
    const html =
      '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Example</title>' +
      '<meta property="og:description" content="Bags in one list. Which fabrics count is my call."></head><body>' +
      '<main><input type="search" placeholder="Left out bags"></main></body></html>';
    expect(phrases(html)).toEqual(["my call", "Left out"]);
  });

  it("reads the attributes of a citation link: only its quoted title is exempt", () => {
    const html = page(
      '<p>Light.<a data-cite="" href="https://reviews.example.com/a" title="When I checked it">Review</a></p>',
    );
    expect(phrases(html)).toEqual(["When I checked"]);
  });

  it("reads an attribute without splitting the visible sentence around its element", () => {
    const html = page('<p>I <span title="Technical note">couldn’t</span> find a care page.</p>');
    expect(findProcessVoice(html)).toEqual([
      { rule: "could-not-find", phrase: "I couldn't find", sentence: "I couldn't find a care page." },
    ]);
    expect(readerText(html)).toBe("Example\nI couldn't find a care page.\nTechnical note");
  });
});

describe("findProcessVoice: ordinary outbound links are the site's own words", () => {
  it("reads the label of an outbound link that is not marked as a citation title", () => {
    expect(phrases(page('<p><a href="https://maker.example.com/care">When I checked</a> the care page.</p>'))).toEqual([
      "When I checked",
    ]);
  });

  it.each([
    ["the marker inside another attribute's value", '<a href="https://example.com/" title="a data-cite b">my call</a>'],
    ["the marker on an internal link", '<a data-cite="" href="/about">my call</a>'],
    ["the marker on a link with no address", "<a data-cite>my call</a>"],
  ])("reads a link label with %s", (_, link) => {
    expect(phrases(page(`<p>${link}</p>`))).toEqual(["my call"]);
  });

  it("exempts a marked outbound link written with the attribute bare or in single quotes", () => {
    expect(phrases(page("<p><a data-cite href='https://example.com/'>my call</a></p>"))).toEqual([]);
  });
});

describe("findProcessVoice: one finding per sentence", () => {
  it("reports a sentence with two phrases once, by its first phrase", () => {
    expect(findProcessVoice(page("<p>Clean. My call: I found no data, so left out. Fine.</p>"))).toEqual([
      { rule: "my-call", phrase: "My call", sentence: "My call: I found no data, so left out." },
    ]);
  });

  it("reports each matching sentence of a paragraph, in order", () => {
    expect(findProcessVoice(page("<p>I found no data. Fine. Left out here! And my call?</p>"))).toEqual([
      { rule: "found-none", phrase: "I found no", sentence: "I found no data." },
      { rule: "left-out", phrase: "Left out", sentence: "Left out here!" },
      { rule: "my-call", phrase: "my call", sentence: "And my call?" },
    ]);
  });
});

describe("hasProcessVoice: the gate's first-match form", () => {
  it.each([
    ["a phrase in body text", "<p>Fine. I found no data.</p>", true],
    ["a phrase in an attribute", '<p title="my call">Fine.</p>', true],
    ["clean copy", "<p>Challenge's FAQ gave no care guidance on 23 Oct 2026.</p>", false],
    ["a phrase in a marked citation title", '<p><a data-cite="" href="https://example.com/">my call</a></p>', false],
  ])("reports %s as %s", (_, body, expected) => {
    expect(hasProcessVoice(page(body))).toBe(expected);
  });
});

describe("scanning work grows in step with the page (security review P2)", () => {
  /** One paragraph of `n` short sentences that each match, the case that made the excerpt search quadratic. */
  const crowded = (n: number): string => page(`<p>${"I found no data. ".repeat(n)}</p>`);
  /** The same with the first rule's phrase, which the gate's form meets on the first pattern it tries. */
  const firstRule = (n: number): string => page(`<p>${"Left out here. ".repeat(n)}</p>`);
  /** As many clean sentences: nothing to find, so every pattern is tried along the whole paragraph. */
  const clean = (n: number): string => page(`<p>${"Plain data here. ".repeat(n)}</p>`);
  /** A first paragraph that matches, then `n` clean paragraphs: one line each, which the gate's form never reaches. */
  const firstBlock = (n: number): string => page(`<p>I found no data.</p>${"<p>Plain data here.</p>".repeat(n)}`);

  // 4,000 and 16,000 sentences: about 70 KB and 270 KB, both under the seal's 2 MiB file limit. The work is counted,
  // not timed, so a busy machine cannot move it: four times the page takes four times the work when the scan is linear
  // (a little over, for the binary search that finds each sentence) and sixteen times when it is quadratic.
  const SMALL = 4_000;
  const LARGE = 16_000;
  const LINEAR = 4.5;

  /**
   * Holds each meter apart within `LINEAR` times the smaller page's count, so a blow-up in one cannot hide behind the
   * other, and requires both to have counted, so a meter that stops counting fails instead of passing on 0 / 0.
   */
  const expectLinear = (small: VoiceSteps, large: VoiceSteps): void => {
    expect(small.reading).toBeGreaterThan(0);
    expect(small.matching).toBeGreaterThan(0);
    expect(large.reading / small.reading).toBeLessThan(LINEAR);
    expect(large.matching / small.matching).toBeLessThan(LINEAR);
  };

  it("finds every sentence of a large page with work linear in its size", () => {
    expect(findProcessVoice(crowded(SMALL))).toHaveLength(SMALL);
    expect(findProcessVoice(crowded(LARGE))).toHaveLength(LARGE);
    expectLinear(findingSteps(crowded(SMALL)), findingSteps(crowded(LARGE)));
  });

  it("reads a large clean page whole with work linear in its size", () => {
    expect(findProcessVoice(clean(LARGE))).toEqual([]);
    expect(hasProcessVoice(clean(LARGE))).toBe(false);
    expectLinear(findingSteps(clean(SMALL)), findingSteps(clean(LARGE)));
    expectLinear(gateSteps(clean(SMALL)), gateSteps(clean(LARGE)));
  });

  it("checks a crowded page in the gate's form with work linear in its size", () => {
    expect(hasProcessVoice(crowded(LARGE))).toBe(true);
    expectLinear(gateSteps(crowded(SMALL)), gateSteps(crowded(LARGE)));
  });

  it("stops at the first match in the gate's form: the sentences after it add no matching work", () => {
    expect(hasProcessVoice(firstRule(LARGE))).toBe(true);
    const small = gateSteps(firstRule(SMALL));
    const large = gateSteps(firstRule(LARGE));
    expect(small.reading).toBeGreaterThan(0);
    expect(small.matching).toBeGreaterThan(0);
    expect(large.matching).toBe(small.matching);
    expect(large.reading / small.reading).toBeLessThan(LINEAR);
  });

  it("stops at the first matching block in the gate's form: the blocks after it add no matching work", () => {
    expect(hasProcessVoice(firstBlock(LARGE))).toBe(true);
    expect(findProcessVoice(firstBlock(LARGE))).toHaveLength(1);
    const small = gateSteps(firstBlock(SMALL));
    const large = gateSteps(firstBlock(LARGE));
    expect(small.reading).toBeGreaterThan(0);
    expect(small.matching).toBeGreaterThan(0);
    expect(large.matching).toBe(small.matching);
    expect(large.reading / small.reading).toBeLessThan(LINEAR);
  });

  /** The CPU time, in milliseconds, this test's own thread spends on `scan`. */
  const cpuMs = (scan: () => unknown): number => {
    const started = process.threadCpuUsage();
    scan();
    const used = process.threadCpuUsage(started);
    return (used.user + used.system) / 1000;
  };

  // The counts leave out the regular-expression engine's own backtracking. Both forms scan each large page in tens
  // of milliseconds, and one pattern that backtracks along the line takes seconds, so this generous ceiling of thread
  // CPU time (never wall-clock time) catches such a pattern, or an uncounted quadratic step, without failing on a busy
  // machine.
  const CPU_CEILING_MS = 1_500;

  it.each([
    ["clean", clean],
    ["crowded", crowded],
  ])("scans a large %s page in both forms well inside a generous CPU-time ceiling", (_name, page) => {
    const html = page(LARGE);
    expect(cpuMs(() => findProcessVoice(html))).toBeLessThan(CPU_CEILING_MS);
    expect(cpuMs(() => hasProcessVoice(html))).toBeLessThan(CPU_CEILING_MS);
  });
});
