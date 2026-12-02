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
 * `cu <abbr>in</abbr>` reads `cu in`), where a URL slug (`/cu-in`) or a hashed file name (`app-9in3.js`) cannot be:
 * `cu-in`, `cu ins`, `cubic in.`, and `in3` or `inches³` just after a number (`1343 in3`; `1 in 3` is not one).
 */
const CUBIC_INCHES_IN_TEXT =
  /(?<![A-Za-z])cu[\s.-]+in(?:s|ch(?:es)?)?\b\.?|\bcubic[\s-]+in(?:ch(?:es)?)?\b\.?|(?<=\d\s{0,3})in(?:ch(?:es)?)?\.?(?:\s*(?:³|\^3)|3\b)/gi;

/** The character references that can spell those words: the spaces (no-break, narrow, thin) and the superscript three. */
const REFERENCES: ReadonlyArray<[RegExp, string]> = [
  [/&nbsp;|&#0*160;|&#x0*a0;|&#0*8239;|&#x0*202f;|&thinsp;|&#0*8201;|&#x0*2009;|&#0*32;|&#x0*20;/gi, " "],
  [/&sup3;|&#0*179;|&#x0*b3;/gi, "³"],
];

const EXCERPT_CHARS = 40;

const fold = (text: string) => text.replace(/\s+/g, " ");

/** Elements whose content is never shown as text. */
const HIDDEN_CONTENT = /^<(script|style)\b/i;

/**
 * The page's text as a reader sees it: tags removed, script and style content dropped, every new line kept so line
 * numbers hold. `at[i]` is the offset in `html` of the text's character `i`. One pass, no backtracking.
 */
function visibleText(html: string): { text: string; at: number[] } {
  const lower = html.toLowerCase();
  const parts: string[] = [];
  const at: number[] = [];
  let i = 0;
  while (i < html.length) {
    const open = html.indexOf("<", i);
    const textEnd = open === -1 ? html.length : open;
    parts.push(html.slice(i, textEnd));
    for (let k = i; k < textEnd; k++) at.push(k);
    if (open === -1) break;
    const close = html.indexOf(">", open);
    let end = close === -1 ? html.length : close + 1;
    const hidden = HIDDEN_CONTENT.exec(html.slice(open, open + 8))?.[1]?.toLowerCase();
    if (hidden !== undefined) {
      const closing = lower.indexOf(`</${hidden}`, end);
      const after = closing === -1 ? -1 : html.indexOf(">", closing);
      end = after === -1 ? html.length : after + 1;
    }
    for (let k = open; k < end; k++) {
      if (html[k] === "\n") {
        parts.push("\n");
        at.push(k);
      }
    }
    i = end;
  }
  return { text: parts.join(""), at };
}

/** Every mention of cubic inches in a built page, in page order. An empty list means the page passes. */
export function findCubicInches(html: string): VolumeUnitFinding[] {
  // References never span a line, so decoding them keeps every line number.
  const page = REFERENCES.reduce((acc, [pattern, char]) => acc.replace(pattern, char), html);
  const found: Array<{ start: number; end: number; phrase: string }> = [];
  for (const match of page.matchAll(CUBIC_INCHES)) {
    found.push({ start: match.index, end: match.index + match[0].length, phrase: match[0] });
  }
  const visible = visibleText(page);
  for (const match of visible.text.matchAll(CUBIC_INCHES_IN_TEXT)) {
    const start = visible.at[match.index] ?? 0;
    const end = (visible.at[match.index + match[0].length - 1] ?? start) + 1;
    // A mention the whole-page pass found already (`1343 cu in` in the text) is reported once.
    if (found.some((f) => f.start < end && start < f.end)) continue;
    found.push({ start, end, phrase: match[0] });
  }
  return found
    .sort((a, b) => a.start - b.start)
    .map(({ start, end, phrase }) => ({
      phrase: fold(phrase),
      line: page.slice(0, start).split("\n").length,
      excerpt: fold(page.slice(Math.max(0, start - EXCERPT_CHARS), end + EXCERPT_CHARS)).trim(),
    }));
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
