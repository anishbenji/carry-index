/**
 * Units rule 5 (docs/units.md, ADR-0052): no built page may name cubic inches. The scanner (`findCubicInches`) and the
 * deploy gate's form live in `packages/deploy/src/volume-units.ts`; `checkBuiltPagesForCubicInches` is the report
 * `bun run size` prints after the build, as CI does.
 */

import { lstatSync } from "node:fs";
import { join } from "node:path";
import { builtPages } from "../../deploy/src/copy-voice.ts";
import { findCubicInches, hasCubicInches } from "../../deploy/src/volume-units.ts";
import { escapeControls } from "./ci-log.ts";
import type { PrivateDiagnosticsOptions } from "./copy-voice-report.ts";
import { opaqueReferences, quote, writePrivateDiagnostics } from "./copy-voice-report.ts";
import { WEB_DIST } from "./gates.ts";

export type { VolumeUnitFinding } from "../../deploy/src/volume-units.ts";
export { findCubicInches, hasCubicInches };

/** Whether anything, a link included, stands at `dist`: before the first build there is nothing to read. */
function builtDistExists(dist: string): boolean {
  try {
    lstatSync(dist);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

/** The hint a CI run prints in place of the pages, lines and phrases. */
export const VOLUME_UNITS_CI_HINT = "  run bun run size locally to see each page, line and phrase";

/** The most mentions of one page a local run lists in its private file. */
export const VOLUME_UNITS_EXCERPTS_PER_PAGE = 5;
/** The most mentions a local run lists across the build; later failing pages are listed without them. */
export const VOLUME_UNITS_EXCERPTS_PER_BUILD = 50;

/**
 * Every built page under apps/web/dist, read for cubic inches; fails on any mention, and on any page it could not read
 * safely. Pages are read as the deploy gate reads them (security-sol r1 F1): a link is never followed, and a special
 * file, a page replaced since the walk or one over the seal's size caps is refused unread.
 *
 * Neither form prints a page's name or words (security-sol r2 F1): this runs before the deploy gate has checked the
 * pages' words (the privacy wall), and a terminal is easily pasted or shared. In CI (`ci`) it prints the counts and a
 * fixed hint only, as the CI log of a public repository is public, and stops reading a page at its first mention. A
 * local run prints each failing or unread page by an opaque reference (`#<n> <ref>`, as copy-voice does) and writes
 * the page name, line, phrase and the text around each mention, control and format characters escaped, to an
 * owner-only file outside the checkout and the build. It lists at most `VOLUME_UNITS_EXCERPTS_PER_PAGE` mentions of a
 * page and `VOLUME_UNITS_EXCERPTS_PER_BUILD` across the build, so a build of many mentions stays small in memory
 * (security-sol r2 F2).
 */
export function checkBuiltPagesForCubicInches(
  root: string,
  options: { ci: boolean } & PrivateDiagnosticsOptions,
): { ok: boolean; lines: string[] } {
  const dist = join(root, WEB_DIST);
  const { key, ref } = opaqueReferences();
  const file = (page: string) => quote(`${WEB_DIST}/${page}`);
  let pages = 0;
  let failing = 0;
  let listed = 0;
  let omitted = false;
  const unread: string[] = [];
  const failed: string[] = [];
  const diagnostics: string[] = [];
  for (const { path, html } of builtDistExists(dist) ? builtPages(dist) : []) {
    pages += 1;
    if (html === undefined) {
      unread.push(path);
      if (!options.ci) diagnostics.push(`${ref(path)} volume-units/unread file=${file(path)}`);
      continue;
    }
    const room = options.ci ? 0 : Math.min(VOLUME_UNITS_EXCERPTS_PER_PAGE, VOLUME_UNITS_EXCERPTS_PER_BUILD - listed);
    // One more than there is room for, so a page with mentions left out is told from one listed in full.
    const findings = room > 0 ? findCubicInches(html, room + 1) : [];
    if (room > 0 ? findings.length === 0 : !hasCubicInches(html)) continue;
    failing += 1;
    if (options.ci) continue;
    failed.push(path);
    for (const f of findings.slice(0, room)) {
      diagnostics.push(
        `${ref(path)} volume-units file=${file(path)} line=${f.line} phrase=${quote(f.phrase)} excerpt=${quote(f.excerpt)}`,
      );
      listed += 1;
    }
    if (room === 0 || findings.length > room) {
      diagnostics.push(`${ref(path)} volume-units file=${file(path)} more mentions not listed`);
      omitted = true;
    }
  }
  if (failing === 0 && unread.length === 0) {
    return {
      ok: true,
      lines: [`volume units: ${pages} built page(s) checked, none names cubic inches (units rule 5)`],
    };
  }
  const lines: string[] = [];
  if (unread.length > 0) {
    lines.push(
      `volume units: ${unread.length} of ${pages} built page(s) could not be read safely (a link, a special file or over the size cap)`,
    );
  }
  if (failing > 0) {
    lines.push(
      `volume units: ${failing} of ${pages} built page(s) name cubic inches (units rule 5: volume reads in litres)`,
    );
  }
  if (options.ci) {
    lines.push(VOLUME_UNITS_CI_HINT);
    return { ok: false, lines };
  }
  for (const page of unread) lines.push(`  UNREAD ${ref(page)}`);
  for (const page of failed) lines.push(`  FAIL ${ref(page)}`);
  if (omitted) {
    lines.push(
      `volume units: at most ${VOLUME_UNITS_EXCERPTS_PER_PAGE} mentions per page and ${VOLUME_UNITS_EXCERPTS_PER_BUILD} per build are listed; fix these and run again for the rest`,
    );
  }
  const written = writePrivateDiagnostics(
    "volume-units",
    dist,
    { ...options, repoRoot: options.repoRoot ?? root },
    key,
    diagnostics,
  );
  lines.push(
    `volume units: page names, lines, phrases and the text around them for the #references above are in ${escapeControls(written)} (private: never paste or upload it)`,
  );
  return { ok: false, lines };
}
