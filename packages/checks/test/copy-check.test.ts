import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CLAIM_TAG_RULE,
  CLAIM_TAGS,
  DOUBLED_WORD_RULE,
  doubledWords,
  EM_DASH_RULE,
  emDash,
  IDIOM_RULES,
  idiomHits,
  isClaimTag,
  isOversizedClaimTag,
  maskQuoted,
  oversizedClaimTag,
  withoutFootnote,
} from "../../deploy/src/copy-idiom.ts";
import type { VoiceSteps } from "../../deploy/src/copy-voice.ts";
import {
  COPY_VOICE_RULES,
  copyGateSteps,
  copyProblemSteps,
  findCopyProblems,
  findProcessVoice,
  hasCopyProblem,
  readerText,
  scanSiteCopy,
  siteCopyFailures,
} from "../../deploy/src/copy-voice.ts";
import { MAX_FILE_BYTES } from "../../deploy/src/seal.ts";
import { copyCheckReport } from "../src/copy-check-report.ts";
import { findRegexes, makeTree, unboundedQuantifiers } from "./helpers.ts";

/** A synthetic built page: the body as given, inside the shell every page has. */
const page = (body: string): string =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Example</title></head><body><main>${body}</main></body></html>`;

const rules = (html: string): string[] => findCopyProblems(html).map((f) => f.rule);
const found = (html: string): { rule: string; phrase: string }[] =>
  findCopyProblems(html).map(({ rule, phrase }) => ({ rule, phrase }));

/**
 * An expected-clean check that cannot pass by accident: the page must read whole (an unread page has no reader text and
 * no findings, so it would pass any exemption test), and then have no finding in any group.
 */
function expectClean(html: string): void {
  expect(readerText(html), "the page read whole").not.toBe("");
  expect(findCopyProblems(html)).toEqual([]);
}

const ROOT = new URL("../../../", import.meta.url);

/**
 * The two process-voice patterns that predate the shape rule, by id, with the one breach each may keep. Both are linear
 * all the same: `\w*` ends the pattern, so nothing after it can make it give characters back, and `\d+` sits after
 * `\b` and before a space, so it starts only at a run's first digit and stops at the run's end.
 */
const VOICE_SHAPE_EXCEPTIONS: Readonly<Record<string, readonly string[]>> = {
  "could-not-find": [String.raw`\w*`],
  "sources-agree": [String.raw`\d+`],
};

/** The atom a closing bracket leaves: a whole group. */
const GROUP = "(…)";

/**
 * Why a pattern's source is not linear by shape, one entry per breach (the repeated atom and its quantifier): an empty
 * list is a pass. Linear by shape means no `*`; no `+` but `\s+`; no open-ended `{n,}`; no quantifier but `?` on a
 * group, so no repeat can nest inside a repeat; and at most one `{m,n}` range in any one path through an alternation,
 * so no two bounded gaps can trade characters. A fixed `{n}` is no range. The source is read token by token: an escape
 * (`\\` included) is one atom, and a character class is one atom whose `*` and `+` are literal.
 */
function shapeBreaches(source: string): string[] {
  const breaches: string[] = [];
  // One frame per open group: the ranges on the current branch so far, and the most on any finished branch.
  const frames = [{ current: 0, most: 0 }];
  const top = () => frames[frames.length - 1] ?? { current: 0, most: 0 };
  let atom = "";
  let i = 0;
  while (i < source.length) {
    const rest = source.slice(i);
    const quantifier = /^(?:[*+?]|\{\d+(?:,\d*)?\})\??/.exec(rest)?.[0];
    if (quantifier !== undefined && atom !== "") {
      const base = quantifier.replace(/(?<=.)\?$/, "");
      if (atom === GROUP && base !== "?") breaches.push(`${atom}${base}`);
      else if (base === "*" || (base === "+" && atom !== "\\s") || /^\{\d+,\}$/.test(base))
        breaches.push(`${atom}${base}`);
      if (/^\{\d+,\d+\}$/.test(base)) {
        top().current += 1;
        if (top().current > 1) breaches.push(`second range ${atom}${base}`);
      }
      atom = "";
      i += quantifier.length;
    } else if (rest.startsWith("\\")) {
      atom = rest.slice(0, 2);
      i += 2;
    } else if (rest.startsWith("[")) {
      let end = 1;
      while (end < rest.length && rest[end] !== "]") end += rest[end] === "\\" ? 2 : 1;
      atom = rest.slice(0, end + 1);
      i += end + 1;
    } else if (rest.startsWith("(")) {
      frames.push({ current: 0, most: 0 });
      atom = "";
      i += /^\((?:\?(?::|=|!|<=|<!|<[A-Za-z]\w*>))?/.exec(rest)?.[0].length ?? 1;
    } else if (rest.startsWith(")")) {
      const group = frames.pop() ?? { current: 0, most: 0 };
      top().current += Math.max(group.current, group.most);
      if (top().current > 1) breaches.push("second range after a group");
      atom = GROUP;
      i += 1;
    } else if (rest.startsWith("|")) {
      top().most = Math.max(top().most, top().current);
      top().current = 0;
      atom = "";
      i += 1;
    } else {
      atom = rest.charAt(0);
      i += 1;
    }
  }
  return breaches;
}

describe("IDIOM_RULES", () => {
  it("gives each rule a distinct fixed id, apart from the process voice ids and the scans", () => {
    const ids = [
      ...COPY_VOICE_RULES.map((r) => r.id),
      ...IDIOM_RULES.map((r) => r.id),
      DOUBLED_WORD_RULE,
      EM_DASH_RULE,
    ];
    expect(new Set([...ids, CLAIM_TAG_RULE]).size).toBe(ids.length + 1);
    for (const id of ids) expect(id).toMatch(/^[a-z]+(?:-[a-z]+)*$/);
    expect(ids).not.toContain("unread");
  });

  it("matches case-insensitively except the ULTRA spelling and denier rules", () => {
    for (const { id, pattern } of IDIOM_RULES) {
      expect(pattern.flags.includes("i"), id).toBe(
        id !== "idiom-ultra-run-together" && id !== "idiom-denier-lower-case",
      );
    }
  });

  it("keeps every pattern linear by shape (beside the timing tests): see shapeBreaches", () => {
    for (const { id, pattern } of IDIOM_RULES) expect(shapeBreaches(pattern.source), id).toEqual([]);
  });

  it("holds process voice to the same shape, apart from its two documented exceptions, each still needed", () => {
    for (const { id, pattern } of COPY_VOICE_RULES) {
      const allowed = VOICE_SHAPE_EXCEPTIONS[id] ?? [];
      const breaches = shapeBreaches(pattern.source);
      expect(
        breaches.filter((b) => !allowed.includes(b)),
        id,
      ).toEqual([]);
      for (const exception of allowed) expect(breaches, `${id} no longer needs ${exception}`).toContain(exception);
    }
    expect(Object.keys(VOICE_SHAPE_EXCEPTIONS).every((id) => COPY_VOICE_RULES.some((r) => r.id === id))).toBe(true);
  });
});

describe("shapeBreaches: the linear-shape guard itself", () => {
  it.each([
    ["a bounded repeat of a group holding a bounded repeat", String.raw`(?:\w{1,20} ){1,20}`],
    ["a bounded repeat of a bounded repeat", String.raw`(?:.{1,40}){1,40}`],
    ["an escaped backslash, then a repeat", String.raw`a\\+b`],
    ["a group repeated with +", String.raw`(?:ab)+`],
    ["a group repeated with *", String.raw`(ab)*`],
    ["a group repeated a fixed number of times", String.raw`(?:ab){2}`],
    ["two bounded gaps in one branch", String.raw`a.{1,40}b.{1,40}c`],
    ["two bounded gaps, one inside a group", String.raw`a.{1,40}(?:b[^.]{1,9})c`],
    ["a star", String.raw`a\w*`],
    ["a plus other than \\s+", String.raw`a\d+`],
    ["a lazy star", String.raw`a.*?b`],
    ["an open-ended repeat", String.raw`a.{2,}`],
  ])("refuses %s", (_, source) => {
    expect(shapeBreaches(source)).not.toEqual([]);
  });

  it.each([
    ["an escaped plus", String.raw`a\+b`],
    ["an escaped star and brace", String.raw`a\*\{1,\}`],
    ["a plus inside a character class", String.raw`a[+*]b`],
    ["\\s+", String.raw`\?\s+(?:Yes|No)`],
    ["an optional group", String.raw`elevat(?:e[sd]?|ing)`],
    ["one bounded gap in each of two branches", String.raw`a.{1,40}b|c.{1,40}d`],
    ["one bounded gap in each branch of a group", String.raw`(?:a.{1,9}|b.{1,9})c`],
    ["a fixed count", String.raw`\bUltra\d{3}`],
    ["lookarounds", String.raw`(?<=^|\s)a(?=[.!?;]|$)(?<!b)(?!c)`],
  ])("accepts %s", (_, source) => {
    expect(shapeBreaches(source)).toEqual([]);
  });
});

/** One sentence per pattern in `docs/writing.md` "Tells to avoid", with the rule that must catch it. */
const TELLS: [string, string, string][] = [
  ["The coating does the heavy lifting here.", "idiom-heavy-lifting", "does the heavy lifting"],
  ["The film is doing the real work.", "idiom-heavy-lifting", "doing the real work"],
  ["The backer does real work.", "idiom-heavy-lifting", "does real work"],
  ["Heavy lifting aside, it is light.", "idiom-heavy-lifting", "Heavy lifting"],
  ["The tear figures tell a similar story.", "idiom-whole-story", "tell a similar story"],
  ["Weight tells the whole story.", "idiom-whole-story", "tells the whole story"],
  ["That is the full picture.", "idiom-whole-story", "the full picture"],
  ["Here's the thing: it leaks.", "idiom-heres-the-thing", "Here's the thing"],
  ["Here’s the thing: it leaks.", "idiom-heres-the-thing", "Here's the thing"],
  ["The catch is the price.", "idiom-heres-the-thing", "The catch"],
  ["That's a big if.", "idiom-heres-the-thing", "That's a big if"],
  ["That's a good reminder to test.", "idiom-heres-the-thing", "That's a good reminder"],
  ["It is a reminder that film ages.", "idiom-heres-the-thing", "a reminder that"],
  ["It's worth noting the seams.", "idiom-worth-noting", "It's worth noting"],
  ["The page is worth reading.", "idiom-worth-noting", "is worth reading"],
  ["Worth knowing: it fades.", "idiom-worth-noting", "Worth knowing"],
  ["Notably, it floats.", "idiom-intensifier", "Notably"],
  ["Crucially, it floats.", "idiom-intensifier", "Crucially"],
  ["It is essentially waterproof.", "idiom-intensifier", "essentially"],
  ["It is genuinely light.", "idiom-intensifier", "genuinely"],
  ["It is truly light.", "idiom-intensifier", "truly"],
  ["The zips are seamless.", "idiom-chatbot-word", "seamless"],
  ["It opens seamlessly.", "idiom-chatbot-word", "seamlessly"],
  ["A robust fabric.", "idiom-chatbot-word", "robust"],
  ["It elevates the pack.", "idiom-chatbot-word", "elevates"],
  ["It unlocks more room.", "idiom-chatbot-word", "unlocks"],
  ["Let us delve into film.", "idiom-chatbot-word", "delve"],
  ["A tapestry of fibres.", "idiom-chatbot-word", "tapestry"],
  ["A myriad of options.", "idiom-chatbot-word", "myriad"],
  ["The fabric landscape.", "idiom-chatbot-word", "landscape"],
  ["It boasts a 200d face.", "idiom-chatbot-word", "boasts"],
  ["It delves into film.", "idiom-chatbot-word", "delves"],
  ["The page delved into film.", "idiom-chatbot-word", "delved"],
  ["Delving into film, it is light.", "idiom-chatbot-word", "Delving"],
  ["It elevate the pack.", "idiom-chatbot-word", "elevate"],
  ["It elevated the pack.", "idiom-chatbot-word", "elevated"],
  ["Elevating the pack, it is light.", "idiom-chatbot-word", "Elevating"],
  ["It unlocked more room.", "idiom-chatbot-word", "unlocked"],
  ["Unlocking more room, it is light.", "idiom-chatbot-word", "Unlocking"],
  ["It boasted a 200d face.", "idiom-chatbot-word", "boasted"],
  ["Boasting a 200d face, it is light.", "idiom-chatbot-word", "Boasting"],
  ["The fabric landscapes.", "idiom-chatbot-word", "landscapes"],
  ["Tapestries of fibres.", "idiom-chatbot-word", "Tapestries"],
  ["A testament to the film.", "idiom-testament", "testament to"],
  ["It speaks to the build.", "idiom-testament", "speaks to"],
  ["A nod to sailcloth.", "idiom-testament", "A nod to"],
  ["It is in a class of its own.", "idiom-testament", "in a class of its own"],
  ["How it stacks up against nylon.", "idiom-testament", "stacks up against"],
  ["How it stacks up to nylon.", "idiom-testament", "stacks up to"],
  ["The sweet spot is 200d.", "idiom-sweet-spot", "sweet spot"],
  ["It punches above its weight.", "idiom-sweet-spot", "punches above"],
  ["They punch above their weight.", "idiom-sweet-spot", "punch above"],
  ["It is punching above its weight.", "idiom-sweet-spot", "punching above"],
  ["The best of both worlds.", "idiom-sweet-spot", "best of both worlds"],
  ["It strikes a balance.", "idiom-sweet-spot", "strikes a balance"],
  ["They strike a balance.", "idiom-sweet-spot", "strike a balance"],
  ["It struck a balance.", "idiom-sweet-spot", "struck a balance"],
  ["Striking a balance, it is light.", "idiom-sweet-spot", "Striking a balance"],
  ["The colour stands out.", "idiom-sweet-spot", "stands out"],
  ["The colours stand out.", "idiom-sweet-spot", "stand out"],
  ["The colour stood out.", "idiom-sweet-spot", "stood out"],
  ["Standing out, the colour is red.", "idiom-sweet-spot", "Standing out"],
  ["In short, it is light.", "idiom-signpost", "In short"],
  ["Ultimately, it is light.", "idiom-signpost", "Ultimately"],
  ["At the end of the day, it is light.", "idiom-signpost", "At the end of the day"],
  ["When it comes to weight, it wins.", "idiom-signpost", "When it comes to"],
  ["Whether you're hiking or not.", "idiom-signpost", "Whether you're"],
  ["Whether youre hiking or not.", "idiom-signpost", "Whether youre"],
  ["Whether you are hiking or not.", "idiom-signpost", "Whether you are"],
  ["It isn't just light.", "idiom-not-just", "isn't just"],
  ["It is not just light.", "idiom-not-just", "is not just"],
  ["Not just lighter, but stronger.", "idiom-not-just", "Not just lighter, but"],
  ["Let's look at film.", "idiom-lets-look", "Let's look"],
  ["Lets dive in.", "idiom-lets-look", "Lets dive"],
  ["Let's take a look.", "idiom-lets-look", "Let's take"],
  ["In this section, film.", "idiom-lets-look", "In this section"],
  ["This page covers film.", "idiom-lets-look", "This page covers"],
  ["This page sorts out the names.", "idiom-lets-look", "This page sorts out"],
  ["A deep dive into film.", "idiom-deep-dive", "deep dive"],
  ["A deep-dive into film.", "idiom-deep-dive", "deep-dive"],
  ["It is harder than it looks.", "idiom-deep-dive", "harder than it looks"],
  ["Most of what you need to know.", "idiom-deep-dive", "Most of what you need to know"],
  ["One thing makes it light.", "idiom-deep-dive", "One thing makes"],
  ["One thing does line up.", "idiom-deep-dive", "One thing does"],
  ["One thing is clear.", "idiom-deep-dive", "One thing is"],
  ["The short version: it is light.", "idiom-short-version", "The short version:"],
  ["Two things follow from that.", "idiom-short-version", "Two things follow"],
  ["That is the whole reason.", "idiom-short-version", "the whole reason"],
  ["The tests bear that out.", "idiom-short-version", "bear that out"],
  ["Similar, not the same.", "idiom-not-the-same", "Similar, not the same"],
  ["Different, not the same.", "idiom-not-the-same", "Different, not the same"],
  ["It is ULTRA, so it belongs here.", "idiom-not-the-same", "so it belongs here"],
  ["The zip is a big plus.", "idiom-stock-praise", "a big plus"],
  ["The zip is a strong point.", "idiom-stock-praise", "a strong point"],
  ["Just the right amount of room.", "idiom-stock-praise", "Just the right amount"],
  ["It is an excellent pick.", "idiom-stock-praise", "an excellent pick"],
  ["Is it waterproof? Yes, mostly.", "idiom-answered-question", "? Yes,"],
  ["Does it float? No.", "idiom-answered-question", "? No."],
  ["It is green-ish.", "idiom-ish", "-ish"],
  ["The pack uses Ultra200X.", "idiom-ultra-run-together", "Ultra200"],
  ["The maker's inches per pound.", "idiom-maker-inches", "maker's inches per"],
  ["The maker's pounds per inch.", "idiom-maker-inches", "maker's pounds per"],
  ["Against its other builds, it is light.", "idiom-other-builds", "Against its other builds"],
  [
    "You'll sometimes read that only RX30 has the thicker film.",
    "idiom-correction-frame",
    "You'll sometimes read that",
  ],
  ["You’ll often read that polyester tears more easily.", "idiom-correction-frame", "You'll often read that"],
  ["The loudest number comes from a nylon maker.", "idiom-teaser", "The loudest number comes from"],
  ["Instead there are claims: one from Durston.", "idiom-teaser", "Instead there are claims:"],
  ["EPX uses a 70d ripstop.", "idiom-denier-lower-case", "a 70d"],
  ["It has an 840d face.", "idiom-denier-lower-case", "an 840d"],
  ["Choose the 200d face.", "idiom-denier-lower-case", "the 200d"],
  ["Its 1680d face is heavier.", "idiom-denier-lower-case", "Its 1680d"],
  ["Compare its 400d face.", "idiom-denier-lower-case", "its 400d"],
  ["They beat their 600d siblings.", "idiom-denier-lower-case", "their 600d"],
  ["It comes in 400d or 600d for bottoms.", "idiom-denier-lower-case", "or 600d"],
  ["A nylon grid with 200d yarn.", "idiom-denier-lower-case", "with 200d"],
  ["The woven face is 200d pure UHMWPE.", "idiom-denier-lower-case", "is 200d"],
  ["It is not not waterproof.", DOUBLED_WORD_RULE, "not not"],
  ["The the pack is light.", DOUBLED_WORD_RULE, "The the"],
  ["The pack is light — about 900 g.", EM_DASH_RULE, "—"],
];

describe("findCopyProblems: the AI idiom group", () => {
  it.each(TELLS)("%j fails on %s", (sentence, rule, phrase) => {
    expect(found(page(`<p>${sentence}</p>`))).toEqual([{ rule, phrase }]);
    expect(hasCopyProblem(page(`<p>${sentence}</p>`))).toBe(true);
  });

  it("has at least one failing example for every rule of the group", () => {
    const covered = new Set(TELLS.map(([, rule]) => rule));
    for (const { id } of IDIOM_RULES) expect(covered.has(id), id).toBe(true);
    expect(covered.has(DOUBLED_WORD_RULE)).toBe(true);
    expect(covered.has(EM_DASH_RULE)).toBe(true);
  });

  it("reads a heading of its own as the stock 'Good to know' heading, but not the words inside a sentence", () => {
    expect(rules(page("<h3>Good to know</h3><p>Fine.</p>"))).toEqual(["idiom-stock-praise"]);
    expectClean(page("<p>It is good to know the weight.</p>"));
  });

  it("reports the phrase and the sentence it sits in", () => {
    expect(findCopyProblems(page("<p>It is light. The coating does the heavy lifting. It floats.</p>"))).toEqual([
      {
        rule: "idiom-heavy-lifting",
        phrase: "does the heavy lifting",
        sentence: "The coating does the heavy lifting.",
      },
    ]);
  });

  it("leaves plain statements of fact alone", () => {
    const html = page(
      "<p>ULTRA 200X weighs 155 g/m². Denier is weight per length, not thickness. The pack is light, about 900 g. " +
        "The film is a 0.75 mil PET layer. Owners report the zip sticks. It stands at 50 cm. Its catch is a G-hook. " +
        "The out-of-stock colours return in May. You'll read the weight on the tag. Reviews often read that way.</p>",
    );
    expectClean(html);
  });

  it("checks attribute text and the page description too", () => {
    expect(rules(page('<section aria-label="The whole story">x</section>'))).toEqual(["idiom-whole-story"]);
    expect(
      rules('<!doctype html><title>Example</title><meta name="description" content="A robust pack."><p>Fine.</p>'),
    ).toEqual(["idiom-chatbot-word"]);
  });
});

describe("idiom-ultra-run-together is case-sensitive", () => {
  it.each([
    ["Ultra200X", true],
    ["Ultra100X and Ultra400TX", true],
    ["ULTRA 200X", false],
    ["ULTRA200X", false],
    ["ultra200x", false],
    ["Ultra 200X", false],
    ["Ultralight", false],
  ])("%j in prose fails: %s", (text, fails) => {
    expect(rules(page(`<p>The pack uses ${text}.</p>`)).includes("idiom-ultra-run-together")).toBe(fails);
  });
});

describe("idiom-denier-lower-case: the site's own sentences (S-1)", () => {
  it("leaves the house forms, bare spec entries and a maker's quoted words alone", () => {
    expectClean(page("<p>EPX uses a 70D ripstop. The X styles have a 210-denier face. It is 200 days old.</p>"));
    expectClean(page("<table><tr><td>70d ripstop</td><td>200X + 70d ripstop backer</td></tr></table>"));
    expectClean(page("<li><strong>Backer</strong> 70d recycled-polyester ripstop.</li>"));
    expectClean(page("<p>Challenge describes it as “a 70d ripstop”.</p>"));
  });
});

describe("idiom-em-dash: prose only", () => {
  it("fails an em dash in prose, a heading, a list item or a table cell with words", () => {
    expect(rules(page("<p>Light — very.</p>"))).toEqual([EM_DASH_RULE]);
    expect(rules(page("<h2>Film — the basics</h2>"))).toEqual([EM_DASH_RULE]);
    expect(rules(page("<ul><li>One — two</li></ul>"))).toEqual([EM_DASH_RULE]);
    expect(rules(page("<table><tr><td>— none</td></tr></table>"))).toEqual([EM_DASH_RULE]);
    expect(rules(page("<p>Light&mdash;very.</p>"))).toEqual([EM_DASH_RULE]);
  });

  it("passes the dash that stands for an empty table cell, written or as a reference", () => {
    expectClean(
      page(
        '<table><tr><th>A</th><th>B</th></tr><tr><td>—</td><td class="num"> — </td></tr>' +
          "<tr><td>&mdash;</td><td>&#8212;</td></tr></table>",
      ),
    );
  });

  it("passes dashes in reference and source lists", () => {
    const html = page(
      '<ul class="refs" role="list"><li><a href="https://example.com/a">Maker — Page</a></li></ul>' +
        '<ol class="srclist"><li id="src-1"><a href="https://example.org/x">Shop — Fabric</a> — undated</li></ol>',
    );
    expectClean(html);
  });

  it("does not count an en dash or a hyphen", () => {
    expectClean(page("<p>Light – very, and 50-60 g.</p>"));
  });
});

describe("idiom-doubled-word: a forward scan over whole words", () => {
  it.each([
    ["It is not not waterproof.", ["not not"]],
    ["The the pack.", ["The the"]],
    ["It is is light, and and dry.", ["is is", "and and"]],
    ["It’s it’s light.", ["It's it's"]],
  ])("%j fails on %j", (sentence, phrases) => {
    expect(doubledWords(sentence.replaceAll("’", "'")).map((h) => h.phrase)).toEqual(phrases);
  });

  it.each([
    ["The 2x x scale."],
    ["The 3mm mm scale."],
    ["The full table, table 5."],
    ["Light. Light again."],
    ["A co-op op shop."],
    ["Twenty 20 g bags."],
    ["A 210D d backer."],
  ])("%j passes", (sentence) => {
    expect(doubledWords(sentence)).toEqual([]);
  });

  it("reads a doubled word across inline markup, a line break or a no-break space as the reader does", () => {
    expect(found(page("<p>Look at the <em>the</em> pack.</p>"))).toEqual([
      { rule: DOUBLED_WORD_RULE, phrase: "the the" },
    ]);
    expect(found(page("<p>It is not\nnot waterproof.</p>"))).toEqual([{ rule: DOUBLED_WORD_RULE, phrase: "not not" }]);
    expect(found(page("<p>It is not&nbsp;not waterproof.</p>"))).toEqual([
      { rule: DOUBLED_WORD_RULE, phrase: "not not" },
    ]);
  });

  it("never reads a word across two blocks", () => {
    expectClean(page("<h2>Nylon</h2><p>Nylon is a polyamide.</p>"));
  });
});

describe("AI idiom exemptions are by element, not by sentence", () => {
  it.each([
    ["a blockquote", "<blockquote>The coating does the heavy lifting.</blockquote>"],
    ["a q element", "<p>The maker calls it <q>essentially waterproof</q>.</p>"],
    ["an element marked data-quoted", '<table><tr><td data-quoted="">Ultra200X</td><td>155</td></tr></table>'],
    ["a bare data-quoted", "<p><span data-quoted>robust and seamless</span></p>"],
    ["a quoted citation title", '<p><a data-cite="" href="https://example.com/a">A deep dive into our fabric</a></p>'],
    [
      "a Maker says list",
      '<div class="maker-says"><h4>Maker says</h4><ul><li>A robust, seamless build.</li></ul></div>',
    ],
    ["a reference list", '<ul class="refs"><li><a href="https://example.com/a">The whole story</a></li></ul>'],
    ["a source list", '<ol class="srclist"><li>Forum — SWD Long Haul in Ultra400X</li></ol>'],
  ])("skips the words in %s", (_, body) => {
    expectClean(page(`${body}<p>Fine.</p>`));
  });

  it("reads the site's own words right after a sourced element", () => {
    expect(rules(page('<div class="maker-says"><ul><li>Robust.</li></ul></div><p>A robust pack.</p>'))).toEqual([
      "idiom-chatbot-word",
    ]);
    expect(rules(page("<table><tr><td data-quoted>Ultra200X</td><td>Ultra200X</td></tr></table>"))).toEqual([
      "idiom-ultra-run-together",
    ]);
  });

  it("ends the line where a sourced block ends, for every group (F4)", () => {
    const html = page("<div><blockquote>Fine</blockquote>I found no data.</div>");
    expect(readerText(html)).toBe("Example\nFine\nI found no data.");
    expect(findProcessVoice(html).map((f) => f.rule)).toEqual(["found-none"]);
    expect(rules(html)).toEqual(["found-none"]);
    expect(hasCopyProblem(html)).toBe(true);
  });

  it("closes an italic sourced element for the claim-tag reader too, so a stray end tag reads nothing (F4)", () => {
    expectClean(page("<p><em data-quoted>(forum)</em>(retail)</em> dry.</p>"));
    expect(rules(page("<p><em data-quoted>(forum)</em> dry <em>(forum)</em>.</p>"))).toEqual([CLAIM_TAG_RULE]);
  });

  it("keeps a sentence whole around inline quoted words, so an idiom across them is caught (F5)", () => {
    const html = page("<p>The pack is not just <q>light</q> but waterproof.</p>");
    expect(findCopyProblems(html)).toEqual([
      { rule: "idiom-not-just", phrase: "is not just", sentence: "The pack is not just but waterproof." },
    ]);
    expect(hasCopyProblem(html)).toBe(true);
    // Only the "not just … but" form can match here, and only while the line runs on past the quotation.
    const across = page("<p>The pack is light, not just <q>cheap</q> but waterproof.</p>");
    expect(findCopyProblems(across)).toEqual([
      { rule: "idiom-not-just", phrase: "not just but", sentence: "The pack is light, not just but waterproof." },
    ]);
    expect(hasCopyProblem(across)).toBe(true);
    expect(rules(page('<p>It is not just <span data-quoted="">light</span> but dry.</p>'))).toEqual(["idiom-not-just"]);
  });

  it("reads a dropped citation title as a gap, not as nothing, so the words around it are not doubled (F5)", () => {
    const html = page('<p>Published in <a data-cite="" href="https://example.com/">Gear Guide</a> in 2025.</p>');
    expectClean(html);
    expect(hasCopyProblem(html)).toBe(false);
    expectClean(page("<p>Published in <q>Gear Guide</q> in 2025.</p>"));
    // The reader text is unchanged: process voice still reads the line as the reader does.
    expect(readerText(html)).toBe("Example\nPublished in in 2025.");
  });

  it("never puts the gap marker into a finding's phrase, sentence or tag (F5)", () => {
    const findings = [
      ...findCopyProblems(page('<p>It is <q>x</q> robust <a data-cite="" href="https://example.com/">T</a>.</p>')),
      ...findCopyProblems(page("<p>Dry <em>(for<q>x</q>um)</em>.</p>")),
    ];
    expect(findings.map((f) => f.rule)).toEqual(["idiom-chatbot-word", CLAIM_TAG_RULE]);
    expect(JSON.stringify(findings)).not.toMatch(/\\u00[01][0-9a-f]/);
    expect(findings[0]?.sentence).toBe("It is robust .");
    expect(findings[1]?.phrase).toBe("(for um)");
  });

  it("follows nested elements of the same name to the sourced element's own end", () => {
    const html = page('<div class="maker-says"><div><p>Robust.</p></div><p>Seamless.</p></div><p>Notably light.</p>');
    expect(rules(html)).toEqual(["idiom-intensifier"]);
  });

  it("does not let a void element marked data-quoted swallow the rest of the page", () => {
    expect(rules(page('<p>Fine.<br data-quoted>A robust pack.</p><img data-quoted alt="x" src="/a.svg">'))).toEqual([
      "idiom-chatbot-word",
    ]);
  });

  it("lists a page whose sourced element never closes as unread, so the check fails", () => {
    const tree = makeTree({
      "index.html": page("<p>Clean.</p>"),
      "broken.html": page("<blockquote>Quoted.<p>A robust pack.</p>").replace("</blockquote>", ""),
    });
    try {
      expect(scanSiteCopy(tree.root)).toEqual({ pages: 2, findings: [], omitted: 0, unread: ["broken.html"] });
      expect(siteCopyFailures(tree.root)).toEqual({ pages: 2, failing: [], unread: ["broken.html"] });
    } finally {
      tree.cleanup();
    }
  });

  it("keeps process voice reading sourced elements other than citation titles (no rule relaxed)", () => {
    for (const body of [
      "<blockquote>I found no data.</blockquote>",
      "<p><q>I found no data</q></p>",
      '<table><tr><td data-quoted="">I found no data.</td></tr></table>',
      '<div class="maker-says"><ul><li>I found no data.</li></ul></div>',
      '<ul class="refs"><li>I found no data.</li></ul>',
    ]) {
      expect(
        findProcessVoice(page(body)).map((f) => f.rule),
        body,
      ).toEqual(["found-none"]);
      expect(rules(page(body)), body).toEqual(["found-none"]);
    }
  });
});

describe("quoted words inside a sentence", () => {
  it("skips words inside straight or curly double quotation marks", () => {
    expectClean(page('<p>It called EPX200 "essentially equal" to X-Pac in performance.</p>'));
    expectClean(page("<p>It called EPX200 “essentially equal” to X-Pac.</p>"));
    expectClean(page("<p>It called EPX200 &ldquo;essentially equal&rdquo; to X-Pac.</p>"));
    expectClean(page('<p>The maker says ("truly waterproof") on its page.</p>'));
  });

  it("reads the unquoted words of the same sentence", () => {
    expect(found(page('<p>It called EPX200 "equal" and essentially the same.</p>'))).toEqual([
      { rule: "idiom-intensifier", phrase: "essentially" },
    ]);
  });

  it("masks quoted words followed straight away by a footnote number (F13)", () => {
    expectClean(page('<p>It called EPX200 "essentially equal"<sup><a href="#src-3">3</a></sup> to X-Pac.</p>'));
    expect(maskQuoted('"essentially equal"3 to X-Pac')).not.toContain("essentially");
    expect(idiomHits('It is "essentially equal"12.')).toEqual([]);
  });

  it("still opens no quotation at an inch mark between figures (F13)", () => {
    expect(maskQuoted('A 5" x 10" pocket, essentially flat.')).toBe('A 5" x 10" pocket, essentially flat.');
    expect(rules(page('<p>A 5" x 10" pocket, essentially flat.</p>'))).toEqual(["idiom-intensifier"]);
  });

  it("reads an inch mark after a figure as no quotation", () => {
    expect(rules(page('<p>A 5" pocket and a robust 10" zip.</p>'))).toEqual(["idiom-chatbot-word"]);
    expect(rules(page('<p>The robust" panel.</p>'))).toEqual(["idiom-chatbot-word"]);
  });

  it("masks only inside the marks, keeping the line's length", () => {
    const line = 'It is "essentially equal" here.';
    const masked = maskQuoted(line);
    expect(masked).toHaveLength(line.length);
    expect(masked.startsWith('It is "')).toBe(true);
    expect(masked.endsWith('" here.')).toBe(true);
    expect(masked).not.toContain("essentially");
  });

  // 73 gate r2 P2 reverses the 200-character cap that stood here: the writing standard exempts a verbatim quotation
  // of any length, so a long one is masked whole.
  it("masks a quotation longer than 250 characters (73 gate r2, P2)", () => {
    const quotation = `${"word ".repeat(55)}robust`;
    expect(quotation.length > 250).toBe(true);
    expectClean(page(`<p>He said “${quotation}”.</p>`));
    expectClean(page(`<p>He said "${quotation}".</p>`));
    // The words after the quotation are still read.
    expect(rules(page(`<p>He said “${quotation}” and it is robust.</p>`))).toEqual(["idiom-chatbot-word"]);
  });
});

describe("73 gate r2", () => {
  it("masks each of two quotations joined by a slash (P2)", () => {
    expectClean(page("<p>Shops call it “robust”/“seamless” on their pages.</p>"));
    expectClean(page('<p>Shops call it "robust"/"seamless" on their pages.</p>'));
    expect(maskQuoted('"robust"/"seamless"').includes("robust")).toBe(false);
  });

  it("opens no quotation at an inch mark glued to the next character, with no punctuation list to rely on (P2)", () => {
    expect(maskQuoted('A 5"x10" pocket, essentially flat.')).toBe('A 5"x10" pocket, essentially flat.');
    expect(maskQuoted('The robust"seamless" panel.')).toBe('The robust"seamless" panel.');
    expect(rules(page('<p>A 13"-16" sleeve, robust enough.</p>'))).toEqual(["idiom-chatbot-word"]);
  });

  it("keeps a double prime inside a quotation from closing it (P2)", () => {
    expectClean(page("<p>The maker says “a 16″ laptop sleeve, robust and seamless”.</p>"));
    expect(rules(page("<p>The maker says “a 16″ laptop sleeve” and it is robust.</p>"))).toEqual([
      "idiom-chatbot-word",
    ]);
  });

  it("finds “not just … but” across a long clause in one sentence, and not across sentences (P3)", () => {
    const sentence =
      "The coating offers not just protection from heavy rain while the pack is in use but easier cleaning.";
    expect(found(page(`<p>${sentence}</p>`))).toEqual([
      {
        rule: "idiom-not-just",
        phrase: "not just protection from heavy rain while the pack is in use but",
      },
    ]);
    expect(hasCopyProblem(page(`<p>${sentence}</p>`))).toBe(true);
    expectClean(page("<p>It is light, not just cheap. But it is also dry.</p>"));
    // A decimal point is no sentence end.
    expect(rules(page("<p>It offers not just 2.5 kg of lift but dry storage.</p>"))).toEqual(["idiom-not-just"]);
  });

  it("reads digits outside a footnote as part of the italic text, and strips only footnote markup (P3)", () => {
    expectClean(page("<p>See <em>(Revision) 2026</em> of the sheet.</p>"));
    expectClean(page("<p>It stays dry <em>(maker claim)<sup>1</sup></em>.</p>"));
    expectClean(page('<p>It stays dry <em>(maker claim) <sup><a href="#src-1">1</a></sup></em>.</p>'));
    expect(findCopyProblems(page("<p>It stays dry <em>(unknown tag)<sup>1</sup></em>.</p>"))).toEqual([
      { rule: CLAIM_TAG_RULE, phrase: "(unknown tag)", sentence: "(unknown tag)" },
    ]);
    // A sup that is not only footnote numbers keeps its text, so no footnote-like text can make a tag.
    expect(rules(page("<p>Dry <em>(maker claim)<sup>a</sup></em>.</p>"))).toEqual([]);
  });
});

describe("the claim-tag allow-list", () => {
  it.each(CLAIM_TAGS.map((tag) => [tag]))("allows %s after a claim and before its footnote", (tag) => {
    expectClean(page(`<p>It stays dry <em>${tag}</em> <sup><a href="#src-3">3</a></sup>.</p>`));
  });

  it.each([
    ["(forum)"],
    ["(partner claim)"],
    ["(Maker claim)"],
    ["(maker claims)"],
    ["(owner reports)"],
    ["(my estimate)"],
  ])("fails the unlisted tag %s, reporting the tag", (tag) => {
    expect(findCopyProblems(page(`<p>It stays dry <em>${tag}</em> <sup><a href="#src-3">3</a></sup>.</p>`))).toEqual([
      { rule: CLAIM_TAG_RULE, phrase: tag, sentence: tag },
    ]);
  });

  it("reads a tag after the footnote too, in <i>, with inline markup or references inside", () => {
    expect(rules(page('<p>Dry <sup><a href="#src-3">3</a></sup> <i>(forum)</i>.</p>'))).toEqual([CLAIM_TAG_RULE]);
    expect(rules(page("<p>Dry <em>(<b>forum</b>)</em>.</p>"))).toEqual([CLAIM_TAG_RULE]);
    expect(rules(page("<p>Dry <em>&#40;forum&#41;</em>.</p>"))).toEqual([CLAIM_TAG_RULE]);
    expect(rules(page("<p>Dry <em>( maker claim )</em>.</p>"))).toEqual([CLAIM_TAG_RULE]);
  });

  it("reads a tag with its footnote number inside the italics, so the number cannot hide it (F15)", () => {
    expect(findCopyProblems(page("<p>Dry <em>(forum)<sup>3</sup></em>.</p>"))).toEqual([
      { rule: CLAIM_TAG_RULE, phrase: "(forum)", sentence: "(forum)" },
    ]);
    expect(rules(page('<p>Dry <em>(forum)<sup><a href="#src-3">3</a></sup></em>.</p>'))).toEqual([CLAIM_TAG_RULE]);
    expect(rules(page("<p>Dry <em>(forum) <sup>12</sup></em>.</p>"))).toEqual([CLAIM_TAG_RULE]);
    expect(hasCopyProblem(page("<p>Dry <em>(forum)<sup>3</sup></em>.</p>"))).toBe(true);
    expectClean(page("<p>Dry <em>(maker claim)<sup>3</sup></em>.</p>"));
  });

  it("reads past a grouped or four-digit footnote inside the italics too (G2)", () => {
    expect(
      findCopyProblems(page('<p>Dry <em>(forum) <sup><a href="#src-3">3</a>,<a href="#src-4">4</a></sup></em>.</p>')),
    ).toEqual([{ rule: CLAIM_TAG_RULE, phrase: "(forum)", sentence: "(forum)" }]);
    expect(rules(page("<p>Dry <em>(forum)<sup>1000</sup></em>.</p>"))).toEqual([CLAIM_TAG_RULE]);
    expect(rules(page("<p>Dry <em>(forum)<sup>3, 4, 12</sup></em>.</p>"))).toEqual([CLAIM_TAG_RULE]);
    expect(hasCopyProblem(page("<p>Dry <em>(forum)<sup>1000</sup></em>.</p>"))).toBe(true);
    expectClean(page("<p>Dry <em>(maker claim)<sup>3,4</sup></em>.</p>"));
    expectClean(page('<p>Dry <em>(my view) <sup><a href="#src-3">3</a>,<a href="#src-4">4</a></sup></em>.</p>'));
  });

  it("strips only footnote numbers from a sup: other text after the bracket keeps it from reading as a tag (G2)", () => {
    expect(withoutFootnote("(forum) ", "3,4")).toBe("(forum)");
    expect(withoutFootnote("(forum)", "1000")).toBe("(forum)");
    expect(withoutFootnote("(forum)", "10000")).toBe("(forum)10000");
    expect(withoutFootnote("(forum) ", "3,4,")).toBe("(forum) 3,4,");
    expect(withoutFootnote("(forum) ", "3 4")).toBe("(forum) 3 4");
    expect(withoutFootnote("(forum) ", "x")).toBe("(forum) x");
    // With no sup, nothing is stripped (73 gate r2, P3).
    expect(withoutFootnote("(forum) 3")).toBe("(forum) 3");
  });

  it("leaves italics that are not a whole parenthetical alone", () => {
    expectClean(page("<p>The <em>Hybrid</em> range (2024) and <em>(maker claim)</em>, then <em>see (a)</em>.</p>"));
  });

  it("skips a tag inside quoted or cited text", () => {
    expectClean(page('<p><a data-cite="" href="https://example.com/">Title <em>(forum)</em></a></p>'));
    expectClean(page("<blockquote>It is dry <em>(forum)</em>.</blockquote>"));
  });

  it("fails a page in the gate's form", () => {
    expect(hasCopyProblem(page("<p>Dry <em>(forum)</em>.</p>"))).toBe(true);
    expectClean(page("<p>Dry <em>(owner report)</em>.</p>"));
    expect(hasCopyProblem(page("<p>Dry <em>(owner report)</em>.</p>"))).toBe(false);
  });

  /** The six tags as a page or doc lists them: the italic parentheticals in `text`. */
  const tagsIn = (text: string): string[] => [...text.matchAll(/\*(\([^()*]+\))\*/g)].map((m) => m[1] ?? "");

  it("matches the six tags the fabric hub defines, in its #labels section", () => {
    const hub = readFileSync(new URL("content/materials/articles/index.md", ROOT), "utf8");
    const labels = hub.slice(hub.indexOf("{#labels}"));
    expect(labels).not.toBe(hub);
    const section = labels.slice(0, labels.indexOf("\n## ") === -1 ? undefined : labels.indexOf("\n## "));
    expect(
      tagsIn(
        section
          .split("\n")
          .filter((line) => line.startsWith("- "))
          .join("\n"),
      ),
    ).toEqual([...CLAIM_TAGS]);
  });

  it("matches the six tags docs/writing.md lists under Claim tags", () => {
    const doc = readFileSync(new URL("docs/writing.md", ROOT), "utf8");
    const section = doc.slice(doc.indexOf("## Claim tags"), doc.indexOf("\n## ", doc.indexOf("## Claim tags") + 1));
    expect(
      tagsIn(
        section
          .split("\n")
          .filter((line) => line.startsWith("| *("))
          .join("\n"),
      ),
    ).toEqual([...CLAIM_TAGS]);
  });
});

describe("the copy-check report keeps CI logs to counts for the new groups", () => {
  it("prints counts only, never a page name, phrase or tag, for idiom and claim-tag findings", () => {
    const tree = makeTree({
      "index.html": page("<p>Clean.</p>"),
      "fabrics/private-name.html": page("<p>The coating does the heavy lifting.</p>"),
      "bags/other-name.html": page("<p>Dry <em>(forum)</em>.</p>"),
    });
    try {
      const report = copyCheckReport(tree.root, { ci: true });
      expect(report).toEqual({
        lines: [
          "copy-check: 3 built page(s) read, 2 with a finding, 0 unread",
          "FAIL copy-check: page names and text are not printed in CI; run `bun run copy-check` locally",
        ],
        exitCode: 1,
      });
      const log = report.lines.join("\n");
      for (const secret of ["private-name", "other-name", "heavy lifting", "forum"]) expect(log).not.toContain(secret);
    } finally {
      tree.cleanup();
    }
  });
});

/**
 * The only unbounded quantifiers a rule pattern may use, by rule id, as `unboundedQuantifiers` spells them: the two
 * linear process-voice exceptions (`VOICE_SHAPE_EXCEPTIONS`) and the single `\s+` the AI idiom shape allows.
 */
const RULE_QUANTIFIERS: Readonly<Record<string, readonly string[]>> = {
  ...VOICE_SHAPE_EXCEPTIONS,
  "idiom-answered-question": [String.raw`\s+`],
};

/**
 * Every pattern in the modules that `copy-check` reads a page with, in source order, pinned as reviewed, with the only
 * unbounded quantifiers each may use. Each rule table comes first in its module and is pinned through the table (its
 * shape is held by the `IDIOM_RULES` tests above); every other pattern is spelt out here. Each listed quantifier
 * repeats a set that the pattern's next atom cannot match (a name before `=`, `"` or `'`; white space before `=` or a
 * non-space; letters before `'` or a word's end; a name before `;`), or ends a pattern, so the engine never backtracks
 * along the line. `unboundedQuantifiers` reads `\p{L}+` as `}+`. The step counts (`VoiceSteps`) bound the scan only
 * while every pattern stays linear like this; any change to a pattern here, or a new one, needs a fresh review and an
 * entry here.
 */
const REVIEWED_PATTERNS: ReadonlyArray<[module: string, patterns: ReadonlyArray<[RegExp, readonly string[]]>]> = [
  [
    "copy-voice.ts",
    [
      ...COPY_VOICE_RULES.map(({ id, pattern }): [RegExp, readonly string[]] => [pattern, RULE_QUANTIFIERS[id] ?? []]),
      [/<\/script(?=[\s/>])/gi, []],
      [/<\/style(?=[\s/>])/gi, []],
      [/<\/template(?=[\s/>])/gi, []],
      [/[A-Za-z]/, []],
      [/[A-Za-z0-9-]/, []],
      [
        /([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g,
        ["[^\\s\"'>/=]+", String.raw`\s*`, String.raw`\s*`, '[^"]*', "[^']*", "[^\\s\"'=<>`]+"],
      ],
      [/^\s*https?:/i, [String.raw`\s*`]],
      [/\s+/, [String.raw`\s+`]],
      [/&#(?:[xX]([0-9A-Fa-f]{1,6})|([0-9]{1,7}));/g, []],
      [/&(?:lsquo|rsquo|ldquo|rdquo);/g, []],
      [/[‘’ʼ′]/g, []],
      [/[“”]/g, []],
      [/\s+/g, [String.raw`\s+`]],
      [/[.!?](?=\s|$)/g, []],
    ],
  ],
  [
    "copy-idiom.ts",
    [
      ...IDIOM_RULES.map(({ id, pattern }): [RegExp, readonly string[]] => [pattern, RULE_QUANTIFIERS[id] ?? []]),
      [/\s+/g, [String.raw`\s+`]],
      [/[\p{L}\p{N}]/u, []],
      [/\s/u, []],
      [/\p{L}+(?:'\p{L}+)*/gu, ["}+", "}+", String.raw`(?:'\p{L}+)*`]],
      [/[\p{N}_-]/u, []],
      [/\bnot just\b|\bbut\b|[.!?](?=\s|$)/gi, []],
      [/^\d{1,4}(?:,\s?\d{1,4}){0,9}$/, []],
      [/\) ?\d{1,4}(?:,\s?\d{1,4}){0,9}$/, []],
    ],
  ],
  ["named-refs.ts", [[/&([A-Za-z][A-Za-z0-9]*);/g, ["[A-Za-z0-9]*"]]]],
];

/**
 * The patterns each module compiles at run time: only a global copy of each rule's own pattern, so a rule finds every
 * match on a line while the shared rule keeps no state. Each is pinned above through its rule table.
 */
const REVIEWED_BUILT: Readonly<Record<string, readonly string[]>> = {
  "copy-voice.ts": ['line.matchAll(new RegExp(pattern.source, "gi"))', 'new RegExp(pattern.source, "gi")'],
  "copy-idiom.ts": ["masked.matchAll(new RegExp(pattern.source, flags))", "new RegExp(pattern.source, flags)"],
  "named-refs.ts": [],
};

describe("copy-check patterns stay linear (no catastrophic backtracking)", () => {
  it.each(REVIEWED_PATTERNS)(
    "%s holds only the reviewed patterns, each with only its listed unbounded quantifiers, and builds no other",
    (module, patterns) => {
      const { literals, built } = findRegexes(
        readFileSync(new URL(`../../deploy/src/${module}`, import.meta.url), "utf8"),
      );
      expect(literals).toEqual(patterns.map(([pattern]) => String(pattern)));
      for (const [pattern, allowed] of patterns) {
        expect(unboundedQuantifiers(pattern.source), String(pattern)).toEqual(allowed);
      }
      // A pattern built at run time from anything but a pinned rule, or a string compiled as one, would escape the pin.
      expect(built).toEqual(REVIEWED_BUILT[module]);
    },
  );
});

describe("scanning work grows in step with the page for the new groups (linear patterns)", () => {
  /** Each input built from `n`; the ones the new groups once scanned in quadratic time, or could. */
  const ADVERSARIAL: ReadonlyArray<[string, (n: number) => string]> = [
    ["sentences that each match", (n) => page(`<p>${"It does the heavy lifting — not not. ".repeat(n)}</p>`)],
    ["opening quotation marks that never close", (n) => page(`<p>${' "a'.repeat(n * 4)}</p>`)],
    ["one long word repeated", (n) => page(`<p>${"word ".repeat(n * 4)}</p>`)],
    ["'not just' with no 'but'", (n) => page(`<p>${"not just a ".repeat(n * 2)}</p>`)],
    ["'not just' then 'but' in one long sentence", (n) => page(`<p>not just ${"a ".repeat(n * 4)}but</p>`)],
    ["quotation marks that each close", (n) => page(`<p>${' "a"'.repeat(n * 2)}</p>`)],
    ["one long quotation", (n) => page(`<p>"${"robust ".repeat(n * 2)}x"</p>`)],
    // White space collapses before matching, so only the reading grows here; the matching stays the same.
    ["a question mark before spaces", (n) => page(`<p>?${" ".repeat(n * 8)}x</p>`)],
    ["italic parentheticals", (n) => page(`<p>${"<em>(forum)</em> ".repeat(n)}</p>`)],
    ["nested italics that never close", (n) => page(`<p>${"<em>(".repeat(n)}x</p>`)],
    // Each closes over the cap, so each is read only at its two ends (73 gate r1, P3).
    ["nested oversized italics that close", (n) => page(`<p>${"<em>(".repeat(n)}x${")</em>".repeat(n)}</p>`)],
    ["table cells that each hold a lone dash", (n) => page(`<table><tr>${"<td>—</td>".repeat(n)}</tr></table>`)],
  ];

  // The work is counted, not timed, so a busy machine cannot move it: four times the input takes four times the work
  // when the scan is linear (a little over, for sorting the hits and the binary search that finds each sentence) and
  // sixteen times when it is quadratic.
  const SMALL = 3_000;
  const LARGE = 12_000;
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

  it.each(ADVERSARIAL)("scans %s with work linear in the page, in both forms", (_, make) => {
    const small = make(SMALL);
    const large = make(LARGE);
    expect(large.length).toBeLessThan(MAX_FILE_BYTES);
    expectLinear(copyProblemSteps(small), copyProblemSteps(large));
    expectLinear(copyGateSteps(small), copyGateSteps(large));
  });

  /** A first paragraph with a process-voice phrase, which the gate's form checks first, then `n` blocks of `block`. */
  const firstBlock = (block: string) => (n: number) => page(`<p>I found no data.</p>${block.repeat(n)}`);

  it.each([
    ["clean", firstBlock("<p>Plain data here.</p>"), () => 1],
    ["failing", firstBlock("<p>It does the heavy lifting — not not.</p>"), (n: number) => 1 + n],
  ])(
    "stops at the first failing block in the gate's form: %s blocks after it add no matching work",
    (_, make, findings) => {
      const smallPage = make(SMALL);
      const largePage = make(LARGE);
      expect(hasCopyProblem(largePage)).toBe(true);
      const small = copyGateSteps(smallPage);
      const large = copyGateSteps(largePage);
      expect(small.reading).toBeGreaterThan(0);
      expect(small.matching).toBeGreaterThan(0);
      expect(large.matching).toBe(small.matching);
      expect(large.reading / small.reading).toBeLessThan(LINEAR);
      // The listing form, by contrast, reads and matches every block.
      expect(findCopyProblems(smallPage)).toHaveLength(findings(SMALL));
      expect(copyProblemSteps(smallPage).matching).toBeGreaterThan(SMALL * small.matching);
    },
  );

  /** The CPU time, in milliseconds, this test's own thread spends on `scan`. */
  const cpuMs = (scan: () => unknown): number => {
    const started = process.threadCpuUsage();
    scan();
    const used = process.threadCpuUsage(started);
    return (used.user + used.system) / 1000;
  };

  // The counts leave out the regular-expression engine's own backtracking, and any step a meter misses. So each form
  // also scans each large input under a generous ceiling of thread CPU time (never wall-clock time). A linear scan
  // takes from under 1 ms to about 85 ms there (an M-series Mac, under Vitest), ten times inside the ceiling with room
  // for a slower CI runner, while one pattern that backtracks along the line takes seconds.
  const CPU_CEILING_MS = 1_500;

  it.each(ADVERSARIAL)("scans %s in both forms well inside a generous CPU-time ceiling", (_, make) => {
    const html = make(LARGE);
    expect(cpuMs(() => findCopyProblems(html))).toBeLessThan(CPU_CEILING_MS);
    expect(cpuMs(() => hasCopyProblem(html))).toBeLessThan(CPU_CEILING_MS);
  });
});

describe("73 gate r1", () => {
  it("reads a double prime as an inch mark, not a closing quotation mark (P2)", () => {
    expectClean(page("<p>“A 16″ pocket, robust enough for travel.”</p>"));
    // The mark stays a measurement outside quotation marks: the words after it are still read.
    expect(rules(page("<p>A 16″ pocket is robust.</p>"))).toEqual(["idiom-chatbot-word"]);
  });

  it("collects a paragraph's hits without spreading them into one call (P2)", () => {
    // 300,000 doubled-word hits in 600 kB, under the 2 MiB file cap: spread into push, this many throws a RangeError.
    const line = "a ".repeat(300_001);
    expect(idiomHits(line).filter((hit) => hit.rule === DOUBLED_WORD_RULE)).toHaveLength(300_000);
    expect(found(page(`<p>${line}</p>`))).toEqual([{ rule: DOUBLED_WORD_RULE, phrase: "a a" }]);
  });

  it("reads an italic parenthetical only when its opening bracket closes at its end (P3)", () => {
    expect(isClaimTag("(front) and (back)")).toBe(false);
    expect(isClaimTag("(a) (b)")).toBe(false);
    expect(isClaimTag("(maker claim)")).toBe(true);
    expect(isClaimTag("(see (a) here)")).toBe(true);
    expectClean(page("<p>Print it <em>(front) and (back)</em>.</p>"));
    expect(findCopyProblems(page("<p>Dry <em>(unknown tag)</em>.</p>"))).toEqual([
      { rule: CLAIM_TAG_RULE, phrase: "(unknown tag)", sentence: "(unknown tag)" },
    ]);
  });

  it("knows an italic too long to read whole by its two ends, and never allows it (copy-idiom, P3)", () => {
    expect(isOversizedClaimTag("(forum forum", "forum forum)")).toBe(true);
    expect(isOversizedClaimTag("( forum", "forum) 3,4")).toBe(true);
    expect(isOversizedClaimTag("forum", "forum)")).toBe(false);
    expect(isOversizedClaimTag("(forum", "forum")).toBe(false);
    const phrase = oversizedClaimTag(`(${"forum ".repeat(60)}`);
    expect(phrase.startsWith("(forum forum")).toBe(true);
    expect(phrase.length).toBeLessThan(80);
    expect(CLAIM_TAGS).not.toContain(phrase);
    expect(CLAIM_TAGS).not.toContain(oversizedClaimTag("(maker claim"));
  });

  it("reports an italic parenthetical over the claim-tag limits instead of skipping it (copy-voice, P3)", () => {
    const long = page(`<p>Dry <em>(${"forum, ".repeat(50)}forum)</em>.</p>`);
    expect(rules(long)).toEqual([CLAIM_TAG_RULE]);
    expect(hasCopyProblem(long)).toBe(true);
    const pieces = page(`<p>Dry <em>(${"<b></b>".repeat(500)}forum)<sup>3</sup></em>.</p>`);
    expect(rules(pieces)).toEqual([CLAIM_TAG_RULE]);
    expect(hasCopyProblem(pieces)).toBe(true);
    // A long italic that is not a parenthetical is still no tag.
    expectClean(page(`<p>Dry <em>${"word, ".repeat(60)}word</em>.</p>`));
  });

  it("reports an em dash in each sentence of a paragraph (P3)", () => {
    expect(emDash("Light — very. Strong — too.").map((hit) => hit.at)).toEqual([6, 21]);
    expect(findCopyProblems(page("<p>Light — very. Strong — too.</p>"))).toEqual([
      { rule: EM_DASH_RULE, phrase: "—", sentence: "Light — very." },
      { rule: EM_DASH_RULE, phrase: "—", sentence: "Strong — too." },
    ]);
  });

  it("exempts a lone em dash only in a table cell (P3)", () => {
    expectClean(page("<table><tr><th>—</th><td>—</td><td> <b>—</b> </td></tr></table>"));
    expect(rules(page("<h2>—</h2>"))).toEqual([EM_DASH_RULE]);
    expect(rules(page("<ul><li>—</li></ul>"))).toEqual([EM_DASH_RULE]);
    expect(rules(page("<p>—</p>"))).toEqual([EM_DASH_RULE]);
    expect(rules(page("<dl><dt>Water</dt><dd>—</dd></dl>"))).toEqual([EM_DASH_RULE]);
    expect(hasCopyProblem(page("<h2>—</h2>"))).toBe(true);
    expect(hasCopyProblem(page("<table><tr><td>—</td></tr></table>"))).toBe(false);
  });
});

describe("73 gate r3", () => {
  it("keeps an inch mark inside curly quotation marks from closing the quotation (P2)", () => {
    expect(findCopyProblems(page('<p>A reviewer wrote “A 16" sleeve with a robust zip.”</p>'))).toEqual([]);
    expect(hasCopyProblem(page('<p>A reviewer wrote “A 16" sleeve with a robust zip.”</p>'))).toBe(false);
    expectClean(page('<p>A reviewer wrote &ldquo;A 16" sleeve with a robust zip.&rdquo;</p>'));
    // The words after the curly quotation are still read, and a straight one still closes on a straight mark.
    expect(rules(page('<p>A reviewer wrote “A 16" sleeve” and it is robust.</p>'))).toEqual(["idiom-chatbot-word"]);
    expectClean(page('<p>A reviewer wrote "a robust zip" on it.</p>'));
    expect(maskQuoted('“A 16" robust”')).not.toContain("robust");
  });

  it("reads italic text after a footnote's sup closes as part of the italic (P3)", () => {
    expect(findCopyProblems(page("<p>See <em>(Revision)<sup>1</sup>, 26</em>.</p>"))).toEqual([]);
    expect(hasCopyProblem(page("<p>See <em>(Revision)<sup>1</sup>, 26</em>.</p>"))).toBe(false);
    expect(findCopyProblems(page("<p>The bag is dry <em>(forum)<sup>1</sup></em>.</p>"))).toEqual([
      { rule: CLAIM_TAG_RULE, phrase: "(forum)", sentence: "(forum)" },
    ]);
    // A sup nested in the footnote's sup closes inside it, so it cannot end the footnote early.
    expect(rules(page("<p>Dry <em>(forum)<sup><sup>1</sup>2</sup></em>.</p>"))).toEqual([CLAIM_TAG_RULE]);
    expect(withoutFootnote("(Revision)", "1", ", 26")).toBe("(Revision), 26");
  });

  it("reads an abbreviation's full stop as no sentence end in the “not just … but” scan (P3)", () => {
    const sentence = "It offers not just protection from rain (e.g. at the zip) but easier cleaning.";
    expect(found(page(`<p>${sentence}</p>`))).toEqual([
      { rule: "idiom-not-just", phrase: "not just protection from rain (e.g. at the zip) but" },
    ]);
    expect(hasCopyProblem(page(`<p>${sentence}</p>`))).toBe(true);
    for (const abbreviation of ["i.e.", "etc.", "vs.", "approx.", "E.g."]) {
      expect(rules(page(`<p>It offers not just light, ${abbreviation} small but dry.</p>`)), abbreviation).toEqual([
        "idiom-not-just",
      ]);
    }
    // A word that only ends like one still ends its sentence.
    expectClean(page("<p>It offers not just canvas. But it is dry.</p>"));
    expectClean(page("<p>It offers not just Ivs. But it is dry.</p>"));
  });
});
