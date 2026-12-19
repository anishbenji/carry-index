import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import { MAX_ON_PAGE, MAX_PUBLISHED } from "./later-cards.ts";

const MAX_HTML = 39_999;

export function backpackHtmlSizes(html: string): readonly [gzip: number, brotli: number] {
  const gzip = (level: number) => gzipSync(html, { level }).length;
  const brotli = (quality: number) =>
    brotliCompressSync(html, { params: { [constants.BROTLI_PARAM_QUALITY]: quality } }).length;
  return [Math.max(gzip(8), gzip(9)), Math.max(brotli(4), brotli(11))];
}

/**
 * Stops the build over a `/backpacks` or filter page that cannot ship: cards are never cut down to make one fit (ADR-0017
 * amendments, 13 Dec and 20 Dec 2026), and a list over `most` bags lacks the full cards or comparison without scripts.
 */
export function checkBackpacksPage(
  count: number,
  html: string,
  { file = "backpacks.html", most = MAX_PUBLISHED, measure = backpackHtmlSizes } = {},
): void {
  if (count > MAX_ON_PAGE)
    throw new Error(`${file}: ${count} backpacks, but one page lists at most ${MAX_ON_PAGE} (ADR-0056)`);
  if (count > most)
    throw new Error(
      `${file}: ${count} backpacks, but readers without scripts need page 2 and the comparison page before the ${most + 1}st (ADR-0056)`,
    );
  const sizes = measure(html);
  if (sizes.some((size) => size > MAX_HTML))
    throw new Error(`${file}: the HTML is ${sizes[0]} B gzip and ${sizes[1]} B Brotli, limit ${MAX_HTML} B`);
}
