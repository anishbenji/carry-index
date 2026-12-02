/**
 * Units rule 5 (docs/units.md, ADR-0052): no built page may name cubic inches. The scanner (`findCubicInches`) and the
 * deploy gate's form live in `packages/deploy/src/volume-units.ts`; `checkBuiltPagesForCubicInches` is the report
 * `bun run size` prints after the build, as CI does.
 */

import { lstatSync } from "node:fs";
import { join } from "node:path";
import { builtPages } from "../../deploy/src/copy-voice.ts";
import { findCubicInches } from "../../deploy/src/volume-units.ts";
import { escapeControls } from "./ci-log.ts";
import { WEB_DIST } from "./gates.ts";

export type { VolumeUnitFinding } from "../../deploy/src/volume-units.ts";
export { findCubicInches };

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

/**
 * Every built page under apps/web/dist, read for cubic inches; fails on any mention, and on any page it could not read
 * safely. Pages are read as the deploy gate reads them (security-sol r1 F1): a link is never followed, and a special
 * file, a page replaced since the walk or one over the seal's size caps is refused unread. A local run names the page,
 * line, phrase and the text around it, with control and format characters escaped. In CI (`ci`) it prints the counts
 * and a fixed hint only: the CI log of a public repository is public, and this runs before the deploy gate has checked
 * the pages' words (the privacy wall), so no page name or page text may reach it.
 */
export function checkBuiltPagesForCubicInches(
  root: string,
  options: { ci: boolean },
): { ok: boolean; lines: string[] } {
  const dist = join(root, WEB_DIST);
  const named = (page: string) => escapeControls(`${WEB_DIST}/${page}`);
  let pages = 0;
  const failures: Array<{ page: string; line: string }> = [];
  const unread: string[] = [];
  for (const { path, html } of builtDistExists(dist) ? builtPages(dist) : []) {
    pages += 1;
    if (html === undefined) {
      unread.push(path);
      continue;
    }
    for (const f of findCubicInches(html)) {
      failures.push({
        page: path,
        line: `  FAIL ${named(path)}:${f.line} ${escapeControls(JSON.stringify(f.phrase))}: ${escapeControls(f.excerpt)}`,
      });
    }
  }
  if (failures.length === 0 && unread.length === 0) {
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
  if (failures.length > 0) {
    const failed = new Set(failures.map((f) => f.page)).size;
    lines.push(
      `volume units: ${failed} of ${pages} built page(s) name cubic inches (units rule 5: volume reads in litres)`,
    );
  }
  if (options.ci) lines.push(VOLUME_UNITS_CI_HINT);
  else lines.push(...unread.map((page) => `  UNREAD ${named(page)}`), ...failures.map((f) => f.line));
  return { ok: false, lines };
}
