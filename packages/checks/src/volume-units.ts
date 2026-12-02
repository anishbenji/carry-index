/**
 * Units rule 5 (docs/units.md, ADR-0052): volume is never switched. It reads in litres in both unit systems, so no
 * built page may name cubic inches anywhere: in its text, an attribute or an inline script (the boot snippet once
 * converted litres to cubic inches). `findCubicInches` reads one built page; `checkBuiltPagesForCubicInches` reads every
 * page the build wrote; `bun run size` runs it after the build, as CI does.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { escapeControls } from "./ci-log.ts";
import { findBuiltPages } from "./gates.ts";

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

const fold = (text: string) => text.replace(/\s+/g, " ");

/** Elements whose content is never shown as text. */
const HIDDEN_CONTENT = /^<(script|style)\b/i;

/** A tag's name, opening or closing. */
const TAG_NAME = /^<\/?([a-z][a-z0-9]*)/i;

const HTML_SPACE = " \t\n\f\r";

/**
 * The offset of the `>` that ends the tag opened at `open`, or -1. In an element's tag a quote opens a value only just
 * after `=` (white space allowed), and a `>` inside a quoted value does not end the tag (`<sup title="3 > 2">`); in a
 * comment or a doctype a quote opens nothing (`<!-- don't -->`).
 */
function tagEnd(html: string, open: number): number {
  if (!TAG_NAME.test(html.slice(open, open + 3))) return html.indexOf(">", open);
  let quote = "";
  let afterEquals = false;
  for (let k = open + 1; k < html.length; k++) {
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
 * once.
 */
function visibleText(html: string): { text: string; at: number[]; attributes: Array<{ value: string; at: number }> } {
  const lower = html.toLowerCase();
  const parts: string[] = [];
  const at: number[] = [];
  const attributes: Array<{ value: string; at: number }> = [];
  let i = 0;
  while (i < html.length) {
    const open = html.indexOf("<", i);
    const textEnd = open === -1 ? html.length : open;
    parts.push(html.slice(i, textEnd));
    for (let k = i; k < textEnd; k++) at.push(k);
    if (open === -1) break;
    const close = tagEnd(html, open);
    let end = close === -1 ? html.length : close + 1;
    const tag = html.slice(open, end);
    for (const match of tag.matchAll(TEXT_ATTRIBUTE)) {
      const value = match[1] ?? match[2] ?? match[3] ?? "";
      if (URL_VALUE.test(value)) continue;
      const quoted = match[3] === undefined ? 1 : 0;
      attributes.push({ value, at: open + match.index + match[0].length - quoted - value.length });
    }
    const name = TAG_NAME.exec(html.slice(open, open + 12))?.[1]?.toLowerCase();
    if (name !== undefined && SEPARATE.has(name)) {
      parts.push(" ");
      at.push(open);
    }
    const hidden = HIDDEN_CONTENT.exec(html.slice(open, open + 8))?.[1]?.toLowerCase();
    if (hidden !== undefined) {
      const closing = lower.indexOf(`</${hidden}`, end);
      const after = closing === -1 ? -1 : html.indexOf(">", closing);
      end = after === -1 ? html.length : after + 1;
    }
    // Nothing inside a tag, a comment or a script or style element is text, its new lines included: a tag that wraps
    // across lines (`in<sup\n class="unit">3</sup>`) still joins what it wraps. Line numbers come from `at`.
    i = end;
  }
  return { text: parts.join(""), at, attributes };
}

/** Every mention of cubic inches in a built page, in page order. An empty list means the page passes. */
export function findCubicInches(html: string): VolumeUnitFinding[] {
  // References never span a line, so decoding them keeps every line number.
  const page = REFERENCES.reduce((acc, [pattern, char]) => acc.replace(pattern, char), html);
  const found: Array<{ start: number; end: number; phrase: string }> = [];
  // The characters the whole-page pass matched, so a mention it found already (`1343 cu in` in the text or in an
  // attribute) is reported once; reading a match's own characters keeps the check linear in the page.
  const seen = new Uint8Array(page.length);
  for (const match of page.matchAll(CUBIC_INCHES)) {
    found.push({ start: match.index, end: match.index + match[0].length, phrase: match[0] });
    seen.fill(1, match.index, match.index + match[0].length);
  }
  const fresh = (start: number, end: number) => !seen.subarray(start, end).includes(1);
  const visible = visibleText(page);
  for (const match of visible.text.matchAll(CUBIC_INCHES_IN_TEXT)) {
    const start = visible.at[match.index] ?? 0;
    const end = (visible.at[match.index + match[0].length - 1] ?? start) + 1;
    if (fresh(start, end)) found.push({ start, end, phrase: match[0] });
  }
  // The text a reader hears or sees in an attribute: `data-i="1343 in3"` becomes the text on screen in imperial.
  for (const attribute of visible.attributes) {
    for (const match of attribute.value.matchAll(CUBIC_INCHES_IN_TEXT)) {
      const start = attribute.at + match.index;
      const end = start + match[0].length;
      if (fresh(start, end)) found.push({ start, end, phrase: match[0] });
    }
  }
  // In page order, counting the new lines once across the page rather than once per finding.
  let line = 1;
  let counted = 0;
  return found
    .sort((a, b) => a.start - b.start)
    .map(({ start, end, phrase }) => {
      for (; counted < start; counted++) if (page.charCodeAt(counted) === 10) line++;
      return {
        phrase: fold(phrase),
        line,
        excerpt: fold(page.slice(Math.max(0, start - EXCERPT_CHARS), end + EXCERPT_CHARS)).trim(),
      };
    });
}

/** The hint a CI run prints in place of the pages, lines and phrases. */
export const VOLUME_UNITS_CI_HINT = "  run bun run size locally to see each page, line and phrase";

/**
 * Every built page under apps/web/dist, read for cubic inches; fails on any mention. A local run names the page, line,
 * phrase and the text around it, with control and format characters escaped. In CI (`ci`) it prints the count and a
 * fixed hint only: the CI log of a public repository is public, and this runs before the deploy gate has checked the
 * pages' words (the privacy wall), so no page name or page text may reach it.
 */
export function checkBuiltPagesForCubicInches(
  root: string,
  options: { ci: boolean },
): { ok: boolean; lines: string[] } {
  const pages = findBuiltPages(root);
  const failures = pages.flatMap((page) =>
    findCubicInches(readFileSync(join(root, page), "utf8")).map((f) => ({
      page,
      line: `  FAIL ${escapeControls(page)}:${f.line} ${escapeControls(JSON.stringify(f.phrase))}: ${escapeControls(f.excerpt)}`,
    })),
  );
  if (failures.length === 0) {
    return {
      ok: true,
      lines: [`volume units: ${pages.length} built page(s) checked, none names cubic inches (units rule 5)`],
    };
  }
  const failed = new Set(failures.map((f) => f.page)).size;
  return {
    ok: false,
    lines: [
      `volume units: ${failed} of ${pages.length} built page(s) name cubic inches (units rule 5: volume reads in litres)`,
      ...(options.ci ? [VOLUME_UNITS_CI_HINT] : failures.map((f) => f.line)),
    ],
  };
}
