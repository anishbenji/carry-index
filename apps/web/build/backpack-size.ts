import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import type { PublicModel } from "@cj/schema";
import type { BackpackTreatment } from "../src/BackpacksPage.tsx";

const MAX_HTML = 35_999;
const SUMMARY_TRIGGER = 30_000;
type Sizes = readonly [gzip: number, brotli: number];

export function backpackHtmlSizes(html: string): Sizes {
  const gzip = (level: number) => gzipSync(html, { level }).length;
  const brotli = (quality: number) =>
    brotliCompressSync(html, { params: { [constants.BROTLI_PARAM_QUALITY]: quality } }).length;
  return [Math.max(gzip(8), gzip(9)), Math.max(brotli(4), brotli(11))];
}

const headroom = (size: number, cost: number) => (cost > 0 ? Math.max(0, Math.floor((MAX_HTML - size) / cost)) : 0);

export function trimBackpackCards(sizes: Sizes, marginal: Sizes): boolean {
  return sizes.some((size, i) => size >= SUMMARY_TRIGGER || headroom(size, marginal[i] ?? 0) <= 2);
}

/** Only the card and its table row are removed, preserving the prefix, other models and all shared CSS. */
function withoutBag(html: string, slug: string): string {
  return html
    .replace(new RegExp(`<li class="card" id="bag-${slug}"[\\s\\S]*?(?=<li class="card"|</ol>)`), "")
    .replaceAll(new RegExp(`<tr data-model="${slug}"[\\s\\S]*?</tr>`, "g"), "");
}

function marginalSizes(
  html: string,
  sizes: Sizes,
  models: readonly PublicModel[],
  add: (model: PublicModel) => string,
  measure: (html: string) => Sizes,
): Sizes {
  let gzip = 0;
  let brotli = 0;
  if (models.length >= 3) {
    for (const model of models) {
      const [g, b] = measure(withoutBag(html, model.slug));
      gzip = Math.max(gzip, sizes[0] - g);
      brotli = Math.max(brotli, sizes[1] - b);
    }
    if (gzip > 0 && brotli > 0) return [gzip, brotli];
  }
  const seed = models[0];
  if (!seed) return [0, 0];
  const useGzip = gzip === 0;
  const useBrotli = brotli === 0;
  for (const [i, name] of ["Woodland Daypack", "Summit Hauler", "Riverside Travel Pack"].entries()) {
    let slug = `backpack-size-sample-${i}`;
    while (models.some((model) => model.slug === slug)) slug += "-sample";
    const [g, b] = measure(add({ ...seed, name, slug }));
    if (useGzip) gzip = Math.max(gzip, g - sizes[0]);
    if (useBrotli) brotli = Math.max(brotli, b - sizes[1]);
  }
  return [gzip, brotli];
}

export function chooseBackpackCards(
  models: readonly PublicModel[],
  render: (treatment: BackpackTreatment, models: readonly PublicModel[]) => string,
  measure = backpackHtmlSizes,
): BackpackTreatment {
  if (models.length === 0) return "slim";
  for (const treatment of ["slim", "without-glance"] as const) {
    const html = render(treatment, models);
    const sizes = measure(html);
    if (sizes.some((size) => size >= SUMMARY_TRIGGER)) continue;
    const marginal = marginalSizes(html, sizes, models, (model) => render(treatment, [...models, model]), measure);
    if (!trimBackpackCards(sizes, marginal)) return treatment;
  }
  const sizes = measure(render("compact", models));
  if (sizes.some((size) => size > MAX_HTML))
    throw new Error(`backpacks.html: compact HTML is ${sizes[0]} B gzip and ${sizes[1]} B Brotli, limit ${MAX_HTML} B`);
  return "compact";
}
