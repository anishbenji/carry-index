import { readFileSync } from "node:fs";
import { join } from "node:path";
import { listFiles } from "./files.ts";
import type { LighthousePage } from "./lighthouse.ts";

interface Kind {
  files: RegExp;
  /** Whether its pages show photos, where that divides them. */
  photos?: boolean;
}

const BAGS = /^bags\/[^/]+\.html$/;
/** A photo's address on this site; another site's address may hold `/photos/` too, but not at its start. */
const PHOTO = /["\s]\/photos\//;

/**
 * The kinds of page a build has many of. Numbered pages are in folders of their own, which no pattern reaches.
 *
 * Bag pages are two kinds because only the live site has the photos: a local run that asks for one is refused, and
 * whether a browser asks for a photo further down depends on the browser, so a page that holds any is left to the live
 * check.
 *
 * The fabric comparison and the makers' pages sit beside the notes but have another layout, so one that outgrew the
 * notes would leave no note measured.
 */
const KINDS = {
  "bag page": { files: BAGS, photos: false },
  "bag page with photos": { files: BAGS, photos: true },
  "fabric note": { files: /^fabrics\/(?!compare\.html$)(?![^/]*-makers\.html$)[^/]+\.html$/ },
  "journal post": { files: /^journal\/[^/]+\.html$/ },
} as const satisfies Record<string, Kind>;
export type PageKind = keyof typeof KINDS;

/**
 * The paths on the site of every page of `kind` in the site built at `siteDir`, largest first.
 *
 * Size is the file's own, uncompressed: the browser's work grows with the whole page, and compressed sizes differ
 * between versions of Node and Bun, so two shards could order one build differently. Pages of equal size go by address,
 * for the same reason.
 */
export function pagesBySize(siteDir: string, kind: PageKind): string[] {
  const { files, photos }: Kind = KINDS[kind];
  return listFiles(siteDir, ".", (_, path) => files.test(path))
    .map((file) => ({ path: `/${file.slice(0, -".html".length)}`, html: readFileSync(join(siteDir, file)) }))
    .filter(({ html }) => photos === undefined || PHOTO.test(html.toString("latin1")) === photos)
    .sort((a, b) => b.html.length - a.html.length)
    .map(({ path }) => path);
}

/**
 * `pages` with each one that has `candidates` settled on the first of them whose largest paint is what the page's
 * limits are for. Size alone would lose that: these pages are held to the limits for text, and most bag pages paint a
 * drawing larger than any of their text.
 *
 * Throws when none fits, so that a kind never goes unmeasured without a word.
 */
export async function settlePages(
  pages: readonly LighthousePage[],
  largestPaint: (path: string) => Promise<LighthousePage["lead"]>,
): Promise<LighthousePage[]> {
  const settled: LighthousePage[] = [];
  for (const { candidates, ...page } of pages) {
    let path = candidates === undefined ? page.path : undefined;
    for (const candidate of candidates ?? []) {
      if ((await largestPaint(candidate)) !== page.lead) continue;
      path = candidate;
      break;
    }
    if (path === undefined) throw new Error(`no ${page.name} in the build has ${page.lead} as its largest paint`);
    settled.push({ ...page, path });
  }
  return settled;
}
