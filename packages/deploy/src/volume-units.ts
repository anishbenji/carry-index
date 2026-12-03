/**
 * Units rule 5 (docs/units.md, ADR-0052): volume is never switched. It reads in litres in both unit systems, so no
 * built page may name cubic inches anywhere: in its text, an attribute or an inline script (the boot snippet once
 * converted litres to cubic inches). `findCubicInches` lists one built page's mentions and `hasCubicInches` answers
 * whether it has any; `volumeUnitProblems` is the deploy gate's form, run with check 2 on the sealed site
 * (security-sol r1 F2); `bun run size` runs the local and CI report (`packages/checks/src/volume-units.ts`) after the
 * build.
 */

import { builtPages } from "./copy-voice.ts";
import type { Problem } from "./problems.ts";

export interface VolumeUnitFinding {
  /** The matched words, references decoded and white space folded (`cu in`, `in³`, `cubic inches`). */
  phrase: string;
  /** 1-based line of the built page. */
  line: number;
  /** The text around the phrase, white space folded, so the fix is obvious. */
  excerpt: string;
}

/**
 * The spellings that mean cubic inches wherever they stand, read over the whole page (text, attributes, inline
 * scripts); a letter just before `cu` or `in` means another word.
 */
const CUBIC_INCHES =
  /(?<![A-Za-z])cu(?:\.\s*|\s+)in(?:ch(?:es)?)?\b\.?|(?<![A-Za-z])in\s*(?:³|\^3)|\bcubic[\s-]+inch(?:es)?\b/gi;

/**
 * Looser spellings, read only in the page's visible text (tags removed, so `in<sup>3</sup>` reads `in3` and
 * `cu <abbr>in</abbr>` reads `cu in`) and in the attributes that hold text (`TEXT_ATTRIBUTE`), where a URL slug
 * (`/cu-in`) or a hashed file name (`app-9in3.js`) cannot be: `cu-in`, `cu ins`, `cubic in.`, `cubic in` just after a
 * number (`1343 cubic in`; "cubic in shape" is not one), and `in3` or `inches³` just after a number (`1343 in3`; `1 in 3`
 * is not one).
 */
const CUBIC_INCHES_IN_TEXT =
  /(?<![A-Za-z])cu[\s.-]+in(?:s|ch(?:es)?)?\b\.?|\bcubic[\s-]+inch(?:es)?\b\.?|\bcubic[\s-]+in\.|(?<=\d[\s-]{0,3})cubic[\s-]+in\b|(?<=\d\s{0,3})in(?:ch(?:es)?)?\.?(?:\s*(?:³|\^3)|3\b)/gi;

/** The character references that can spell those words: the spaces (no-break, narrow, thin) and the superscript three. */
const REFERENCES: ReadonlyArray<[RegExp, string]> = [
  [/&nbsp;|&#0*160;|&#x0*a0;|&#0*8239;|&#x0*202f;|&thinsp;|&#0*8201;|&#x0*2009;|&#0*32;|&#x0*20;/gi, " "],
  [/&sup3;|&#0*179;|&#x0*b3;/gi, "³"],
];

const EXCERPT_CHARS = 40;

/** What a scan has examined so far, as a count rather than a time, so a test can bound the work (`VolumeUnitSteps`). */
interface Meter {
  steps: number;
}

/**
 * The work of one scan, as counts rather than times, so a test can bound it on a busy machine: `reading` is the
 * characters examined turning the page into the texts that are read (decoding references, the visible text and the
 * text-bearing attributes, folding white space); `matching` is the start positions the cubic-inch patterns were tried
 * at, plus the characters and steps spent placing, ordering and quoting each mention.
 *
 * The counts bound the scanner's own loops, and they bound the whole scan only while every pattern in this file is
 * linear: a pattern that backtracks along the page (an unbounded `.*` or `[^…]*` followed by more pattern) costs the
 * regular-expression engine time quadratic in the page's length that no count sees. A test in
 * `packages/checks/test/volume-units.test.ts` pins every pattern here as reviewed and refuses any unbounded quantifier
 * (`*`, `+`, `{n,}`) it does not list, and a CPU-time ceiling there catches what the counts miss.
 */
export interface VolumeUnitSteps {
  reading: number;
  matching: number;
}

/** `text` folded as a browser shows it; its characters are added to `meter`. */
const fold = (text: string, meter: Meter) => {
  meter.steps += text.length + 1;
  return text.replace(/\s+/g, " ");
};

const SPACE = /\s/;

/**
 * `text` with each run of white space folded to one space, as a browser shows it (security-sol r1 F3: `1343    cubic in`
 * reads `1343 cubic in`), and the page offset of each kept character; a folded run keeps its first character's offset.
 */
function foldMapped(text: string, at: (k: number) => number, meter: Meter): { text: string; at: number[] } {
  meter.steps += text.length + 1;
  const parts: string[] = [];
  const offsets: number[] = [];
  for (let k = 0; k < text.length; k++) {
    const c = text[k] as string;
    if (SPACE.test(c)) {
      if (k > 0 && SPACE.test(text[k - 1] as string)) continue;
      parts.push(" ");
    } else {
      parts.push(c);
    }
    offsets.push(at(k));
  }
  return { text: parts.join(""), at: offsets };
}

/** Elements whose content is never shown as text. */
const HIDDEN_CONTENT = /^<(script|style)\b/i;

/** A tag's name, opening or closing. */
const TAG_NAME = /^<\/?([a-z][a-z0-9]*)/i;

const HTML_SPACE = " \t\n\f\r";

/**
 * The offset of the `>` that ends the tag opened at `open`, or -1. In an element's tag a quote opens a value only just
 * after `=` (white space allowed), and a `>` inside a quoted value does not end the tag (`<sup title="3 > 2">`); in a
 * comment or a doctype a quote opens nothing (`<!-- don't -->`). The characters examined are added to `meter`.
 */
function tagEnd(html: string, open: number, meter: Meter): number {
  meter.steps += 3;
  if (!TAG_NAME.test(html.slice(open, open + 3))) {
    const end = html.indexOf(">", open);
    meter.steps += (end === -1 ? html.length : end) - open + 1;
    return end;
  }
  let quote = "";
  let afterEquals = false;
  for (let k = open + 1; k < html.length; k++) {
    meter.steps += 1;
    const c = html[k] as string;
    if (quote !== "") {
      if (c === quote) quote = "";
    } else if (c === ">") {
      return k;
    } else if (afterEquals && (c === '"' || c === "'")) {
      quote = c;
      afterEquals = false;
    } else if (c === "=") {
      afterEquals = true;
    } else if (!HTML_SPACE.includes(c)) {
      afterEquals = false;
    }
  }
  return -1;
}

/**
 * Elements that start or end a separate run of text: blocks, table cells, line breaks, and links, so a footnote link
 * (`58 in<sup><a href="#src-3">3</a></sup>`) never joins its number to the text before it. Inline formatting (`sup`,
 * `abbr`, `span`, `b`, `i`, `em`, `strong`) joins, so `in<sup>3</sup>` still reads `in3`.
 */
const SEPARATE = new Set(
  (
    "a address article aside blockquote br caption dd details div dl dt figcaption figure footer form h1 h2 h3 h4 h5 " +
    "h6 header hr li main nav ol option p pre script section style summary table tbody td tfoot th thead tr ul"
  ).split(" "),
);

/**
 * The attributes whose values a reader sees or hears as text (`data-i` and `data-m` are the measurement texts the
 * units switch writes into the page), read for the looser spellings too. URL and asset attributes (`href`, `src`,
 * `class`, `id`) are not, and nor is a value that is a URL (`URL_VALUE`).
 */
const TEXT_ATTRIBUTE =
  /\s(?:data-[im]|aria-(?:label|description|valuetext|roledescription)|title|alt|content|placeholder|label)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;
/** A value that is a URL and nothing else: no space, and a scheme with `//`, `data:`, `mailto:`, `tel:` or a path. */
const URL_VALUE = /^(?:[a-z][a-z0-9+.-]*:\/\/|(?:data|mailto|tel):|\.{0,2}\/)\S*$/i;

/**
 * The page's text as a reader sees it: tags removed, white space inside them included, script and style content
 * dropped, a space where a block, cell, line break or link starts or ends (`SEPARATE`). `at[i]` is the offset in
 * `html` of the text's character `i`, from which a finding's line is counted. `attributes` are the values of the
 * text-bearing attributes, each with the offset of its first character. One pass, no backtracking; each tag is read
 * once. The characters examined are added to `meter`.
 */
function visibleText(
  html: string,
  meter: Meter,
): { text: string; at: number[]; attributes: Array<{ value: string; at: number }> } {
  meter.steps += html.length + 1;
  const lower = html.toLowerCase();
  const parts: string[] = [];
  const at: number[] = [];
  const attributes: Array<{ value: string; at: number }> = [];
  let i = 0;
  while (i < html.length) {
    const open = html.indexOf("<", i);
    const textEnd = open === -1 ? html.length : open;
    meter.steps += textEnd - i + 1;
    parts.push(html.slice(i, textEnd));
    for (let k = i; k < textEnd; k++) at.push(k);
    if (open === -1) break;
    const close = tagEnd(html, open, meter);
    let end = close === -1 ? html.length : close + 1;
    const tag = html.slice(open, end);
    meter.steps += tag.length + 1;
    for (const match of tag.matchAll(TEXT_ATTRIBUTE)) {
      const value = match[1] ?? match[2] ?? match[3] ?? "";
      meter.steps += value.length + 1;
      if (URL_VALUE.test(value)) continue;
      const quoted = match[3] === undefined ? 1 : 0;
      attributes.push({ value, at: open + match.index + match[0].length - quoted - value.length });
    }
    meter.steps += 12 + 8;
    const name = TAG_NAME.exec(html.slice(open, open + 12))?.[1]?.toLowerCase();
    if (name !== undefined && SEPARATE.has(name)) {
      parts.push(" ");
      at.push(open);
    }
    const hidden = HIDDEN_CONTENT.exec(html.slice(open, open + 8))?.[1]?.toLowerCase();
    if (hidden !== undefined) {
      const searched = end;
      const closing = lower.indexOf(`</${hidden}`, end);
      const after = closing === -1 ? -1 : html.indexOf(">", closing);
      end = after === -1 ? html.length : after + 1;
      meter.steps += end - searched + 1;
    }
    // Nothing inside a tag, a comment or a script or style element is text, its new lines included: a tag that wraps
    // across lines (`in<sup\n class="unit">3</sup>`) still joins what it wraps. Line numbers come from `at`.
    i = end;
  }
  return { text: parts.join(""), at, attributes };
}

/**
 * `html` with the space and superscript references decoded; references never span a line, so line numbers hold. Each
 * pass over the page is added to `meter`.
 */
const decodeReferences = (html: string, meter: Meter) =>
  REFERENCES.reduce((acc, [pattern, char]) => {
    meter.steps += acc.length + 1;
    return acc.replace(pattern, char);
  }, html);

/** The text a reader sees, then the text in each attribute that holds it (`data-i="1343 in3"` is shown in imperial). */
function readableTexts(page: string, meter: Meter): Array<{ text: string; at: number[] }> {
  const visible = visibleText(page, meter);
  return [
    foldMapped(visible.text, (k) => visible.at[k] ?? 0, meter),
    ...visible.attributes.map((attribute) => foldMapped(attribute.value, (k) => attribute.at + k, meter)),
  ];
}

/**
 * Where `pattern` first matches `text`, or -1; the start positions it was tried at are added to `meter`, up to the
 * first match.
 */
function search(text: string, pattern: RegExp, meter: Meter): number {
  const at = text.search(pattern);
  meter.steps += (at === -1 ? text.length : at) + 1;
  return at;
}

/**
 * Whether a built page names cubic inches: the same answer as `findCubicInches(html).length > 0`, but it stops at the
 * first mention and keeps none, so a page of many mentions costs no more than one (security-sol r2 F2). CI and the
 * deploy gate need only this.
 */
export function hasCubicInches(html: string): boolean {
  return pageHasCubicInches(html, { steps: 0 }, { steps: 0 });
}

/**
 * `hasCubicInches`, its work added to `reading` and `matching` (`VolumeUnitSteps`). The whole-page pass stops at the
 * page's first mention, and only a page with none there is read for its visible text and text-bearing attributes,
 * where the search stops at the first text holding a mention, at that mention.
 */
function pageHasCubicInches(html: string, reading: Meter, matching: Meter): boolean {
  const page = decodeReferences(html, reading);
  return (
    search(page, CUBIC_INCHES, matching) !== -1 ||
    readableTexts(page, reading).some(({ text }) => search(text, CUBIC_INCHES_IN_TEXT, matching) !== -1)
  );
}

/** The work `hasCubicInches` does on `html` (`VolumeUnitSteps`): the bound that tests hold it to. */
export function gateSteps(html: string): VolumeUnitSteps {
  const reading = { steps: 0 };
  const matching = { steps: 0 };
  pageHasCubicInches(html, reading, matching);
  return { reading: reading.steps, matching: matching.steps };
}

/**
 * The first `limit` mentions of cubic inches in a built page (every one by default), in page order. An empty list means
 * the page passes. Only the mentions returned are given a line and an excerpt.
 */
export function findCubicInches(html: string, limit = Number.POSITIVE_INFINITY): VolumeUnitFinding[] {
  return cubicInchesOfPage(html, limit, { steps: 0 }, { steps: 0 });
}

/** The work `findCubicInches` does on `html`, every mention listed (`VolumeUnitSteps`): the bound tests hold it to. */
export function findingSteps(html: string): VolumeUnitSteps {
  const reading = { steps: 0 };
  const matching = { steps: 0 };
  cubicInchesOfPage(html, Number.POSITIVE_INFINITY, reading, matching);
  return { reading: reading.steps, matching: matching.steps };
}

/** `findCubicInches`, its work added to `reading` and `matching` (`VolumeUnitSteps`). */
function cubicInchesOfPage(html: string, limit: number, reading: Meter, matching: Meter): VolumeUnitFinding[] {
  const page = decodeReferences(html, reading);
  const found: Array<{ start: number; end: number; phrase: string }> = [];
  // The characters the whole-page pass matched, so a mention it found already (`1343 cu in` in the text or in an
  // attribute) is reported once; reading a match's own characters keeps the check linear in the page.
  const seen = new Uint8Array(page.length);
  matching.steps += page.length + 1;
  for (const match of page.matchAll(CUBIC_INCHES)) {
    matching.steps += match[0].length;
    found.push({ start: match.index, end: match.index + match[0].length, phrase: match[0] });
    seen.fill(1, match.index, match.index + match[0].length);
  }
  const fresh = (start: number, end: number) => {
    matching.steps += end - start + 1;
    return !seen.subarray(start, end).includes(1);
  };
  for (const { text, at } of readableTexts(page, reading)) {
    matching.steps += text.length + 1;
    for (const match of text.matchAll(CUBIC_INCHES_IN_TEXT)) {
      const start = at[match.index] ?? 0;
      const end = (at[match.index + match[0].length - 1] ?? start) + 1;
      if (fresh(start, end)) found.push({ start, end, phrase: match[0] });
    }
  }
  // In page order, counting the new lines once across the page rather than once per finding.
  let line = 1;
  let counted = 0;
  return found
    .sort((a, b) => {
      matching.steps += 1;
      return a.start - b.start;
    })
    .slice(0, limit)
    .map(({ start, end, phrase }) => {
      for (; counted < start; counted++) {
        matching.steps += 1;
        if (page.charCodeAt(counted) === 10) line++;
      }
      const around = page.slice(Math.max(0, start - EXCERPT_CHARS), end + EXCERPT_CHARS);
      return { phrase: fold(phrase, matching), line, excerpt: fold(around, matching).trim() };
    });
}

/**
 * The gate's form: one `volume-units` problem per built page that names cubic inches or could not be read. The gate logs
 * only paths, by reference, never the page's words.
 */
export function volumeUnitProblems(siteDir: string): Problem[] {
  const problems: Problem[] = [];
  for (const { path, html } of builtPages(siteDir)) {
    if (html === undefined || hasCubicInches(html)) problems.push({ path, rule: "volume-units" });
  }
  return problems;
}
