import { promisify } from "node:util";
import { brotliCompress, brotliCompressSync, constants, gzip, gzipSync } from "node:zlib";
import { CARDS_IN_HTML } from "./later-cards.ts";

const MAX_HTML = 39_999;

export function backpackHtmlSizes(html: string): readonly [gzip: number, brotli: number] {
  const gzip = (level: number) => gzipSync(html, { level }).length;
  const brotli = (quality: number) =>
    brotliCompressSync(html, { params: { [constants.BROTLI_PARAM_QUALITY]: quality } }).length;
  return [Math.max(gzip(8), gzip(9)), Math.max(brotli(4), brotli(11))];
}

/** `backpackHtmlSizes`, on Node's compression threads. */
async function backpackHtmlSizesAside(html: string): Promise<readonly [gzip: number, brotli: number]> {
  const brotli = (quality: number) =>
    promisify(brotliCompress)(html, { params: { [constants.BROTLI_PARAM_QUALITY]: quality } });
  // Awaited together, so one that fails never leaves another's rejection unhandled.
  const files = await Promise.all([
    promisify(gzip)(html, { level: 8 }),
    promisify(gzip)(html, { level: 9 }),
    brotli(4),
    brotli(11),
  ]);
  const [gzip8, gzip9, brotli4, brotli11] = files.map((file) => file.length) as [number, number, number, number];
  return [Math.max(gzip8, gzip9), Math.max(brotli4, brotli11)];
}

/**
 * Stops the build over a `/backpacks` or filter page that cannot ship: cards are never cut down to make one fit (ADR-0017
 * amendments, 13 Dec and 20 Dec 2026), and a list of more than 20 needs its numbered and comparison pages.
 */
export function checkBackpacksPage(
  count: number,
  html: string,
  { file = "backpacks.html", measure = backpackHtmlSizes } = {},
): void {
  if (count > CARDS_IN_HTML)
    throw new Error(
      `${file}: ${count} backpacks, but readers without scripts need page 2 and the comparison page before the ${CARDS_IN_HTML + 1}st (ADR-0056)`,
    );
  const sizes = measure(html);
  if (sizes.some((size) => size > MAX_HTML))
    throw new Error(`${file}: the HTML is ${sizes[0]} B gzip and ${sizes[1]} B Brotli, limit ${MAX_HTML} B`);
}

/**
 * `checkBackpacksPage` for a whole build: each page's sizes are measured at once, beside the build's other work, and
 * `finish` rejects, as the check throws, for the first page that cannot ship. A build must wait for it before it writes.
 */
export function backpacksPageChecks() {
  const checks: (() => Promise<void>)[] = [];
  return {
    check(count: number, html: string, { file }: { file: string }): void {
      const measured = backpackHtmlSizesAside(html);
      // Held until `finish`, so a build that stops earlier for another reason leaves no unhandled rejection.
      measured.catch(() => {});
      checks.push(async () => {
        const sizes = await measured;
        checkBackpacksPage(count, html, { file, measure: () => sizes });
      });
    },
    async finish(): Promise<void> {
      for (const check of checks) await check();
    },
  };
}
