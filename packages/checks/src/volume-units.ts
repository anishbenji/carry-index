/**
 * Units rule 5 (docs/units.md, ADR-0052): volume is never switched. It reads in litres in both unit systems, so no
 * built page may name cubic inches anywhere: in its text, an attribute or an inline script (the boot snippet once
 * converted litres to cubic inches). `findCubicInches` reads one built page; `checkBuiltPagesForCubicInches` reads every
 * page the build wrote; `bun run size` runs it after the build, as CI does.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { findBuiltPages } from "./gates.ts";

export interface VolumeUnitFinding {
  /** The matched words, references decoded and white space folded (`cu in`, `in³`, `cubic inches`). */
  phrase: string;
  /** 1-based line of the built page. */
  line: number;
  /** The text around the phrase, white space folded, so the fix is obvious. */
  excerpt: string;
}

/** Cubic inches in each spelling a page might use; a letter just before `cu` or `in` means another word. */
const CUBIC_INCHES =
  /(?<![A-Za-z])cu(?:\.\s*|\s+)in(?:ch(?:es)?)?\b\.?|(?<![A-Za-z])in\s*(?:³|\^3)|\bcubic\s+inch(?:es)?\b/gi;

/** The character references that can spell those words: no-break spaces and the superscript three. */
const REFERENCES: ReadonlyArray<[RegExp, string]> = [
  [/&nbsp;|&#160;|&#x0*a0;/gi, " "],
  [/&sup3;|&#179;|&#x0*b3;/gi, "³"],
];

const EXCERPT_CHARS = 40;

const fold = (text: string) => text.replace(/\s+/g, " ");

/** Every mention of cubic inches in a built page, in page order. An empty list means the page passes. */
export function findCubicInches(html: string): VolumeUnitFinding[] {
  // References never span a line, so decoding them keeps every line number.
  const text = REFERENCES.reduce((acc, [pattern, char]) => acc.replace(pattern, char), html);
  const findings: VolumeUnitFinding[] = [];
  for (const match of text.matchAll(CUBIC_INCHES)) {
    const start = match.index;
    const end = start + match[0].length;
    findings.push({
      phrase: fold(match[0]),
      line: text.slice(0, start).split("\n").length,
      excerpt: fold(text.slice(Math.max(0, start - EXCERPT_CHARS), end + EXCERPT_CHARS)).trim(),
    });
  }
  return findings;
}

/** Every built page under apps/web/dist, read for cubic inches; fails on any mention, naming page, line and phrase. */
export function checkBuiltPagesForCubicInches(root: string): { ok: boolean; lines: string[] } {
  const pages = findBuiltPages(root);
  const failures = pages.flatMap((page) =>
    findCubicInches(readFileSync(join(root, page), "utf8")).map((f) => ({
      page,
      line: `  FAIL ${page}:${f.line} "${f.phrase}": ${f.excerpt}`,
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
      ...failures.map((f) => f.line),
    ],
  };
}
