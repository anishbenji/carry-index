import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import type { PublicModel } from "@cj/schema";
import type { BackpackTreatment } from "../src/BackpacksPage.tsx";

const MAX_HTML = 35_999;
const SUMMARY_TRIGGER = 35_000;
type Sizes = readonly [gzip: number, brotli: number];
export function backpackHtmlSizes(html: string): Sizes {
  const gzip = (level: number) => gzipSync(html, { level }).length;
  const brotli = (quality: number) =>
    brotliCompressSync(html, { params: { [constants.BROTLI_PARAM_QUALITY]: quality } }).length;
  return [Math.max(gzip(8), gzip(9)), Math.max(brotli(4), brotli(11))];
}

export function trimBackpackCards(sizes: Sizes): boolean {
  return sizes.some((size) => size >= SUMMARY_TRIGGER);
}

export function chooseBackpackCards(
  models: readonly PublicModel[],
  render: (treatment: BackpackTreatment, models: readonly PublicModel[]) => string,
  measure = backpackHtmlSizes,
): BackpackTreatment {
  if (models.length === 0) return "slim";
  for (const treatment of ["slim", "without-glance"] as const) {
    if (!trimBackpackCards(measure(render(treatment, models)))) return treatment;
  }
  const sizes = measure(render("compact", models));
  if (sizes.some((size) => size > MAX_HTML))
    throw new Error(`backpacks.html: compact HTML is ${sizes[0]} B gzip and ${sizes[1]} B Brotli, limit ${MAX_HTML} B`);
  return "compact";
}
