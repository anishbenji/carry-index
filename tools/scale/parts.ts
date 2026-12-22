/**
 * What a list page's bytes are made of: how much smaller the page gets without each part. Parts share words, so the
 * figures do not add up to the page.
 *
 *   bun tools/scale/parts.ts <checkout> [<page, such as backpacks/page/7>]     the largest list page when not named
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

const size = (html: string) => [
  brotliCompressSync(html, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } }).length,
  gzipSync(html, { level: 8 }).length,
] as const;
const [checkout = ".", named] = process.argv.slice(2);
const site = join(checkout, "apps/web/dist/client");
const pages = named
  ? [`${named}.html`]
  : ["backpacks.html", ...readdirSync(join(site, "backpacks/page")).map((name) => `backpacks/page/${name}`)];
const sized = pages
  .map((page) => ({ page, html: readFileSync(join(site, page), "utf8") }))
  .map(({ page, html }) => ({ page, html, size: size(html) }))
  .sort((a, b) => Math.max(...b.size) - Math.max(...a.size));
const all = sized.map(({ size }) => Math.max(...size)).sort((a, b) => a - b);
console.log(`${checkout}: ${all.length} page(s), smallest ${all[0]}, middle ${all[all.length >> 1]}, largest ${all.at(-1)}`);
const [largest] = sized;
if (!largest) throw new Error("no page");
const { html } = largest;
console.log(`${largest.page}: ${html.length} characters, ${largest.size.join(" / ")} (Brotli / gzip), ${html.match(/data-version=/g)?.length} versions on ${html.match(/<li class="card"/g)?.length} cards`);
const parts: [name: string, find: RegExp][] = [
  ["the inline stylesheet", /<style>[\s\S]*?<\/style>/g],
  ["everything after the cards", /(?<=<\/ol>)[\s\S]*$/g],
  ["everything before the cards, but the stylesheet", /(?:(?<=^)[\s\S]*?(?=<style>))|(?:(?<=<\/style>)[\s\S]*?(?=<ol class="cards"))/g],
  ["one scale number a bag (data-scales)", / data-scales="[^"]*"/g],
  ["makers for the filters (data-makers)", / data-makers="[^"]*"/g],
  ["links to bags on other pages (data-other)", /<ul data-other[\s\S]*?<\/ul>/g],
  ["page links", /<nav[^>]*data-pages[\s\S]*?<\/nav>/g],
  ["fabric lines' bag names", /<p class="used">[\s\S]*?<\/p>/g],
  ["cards: airline figures (data-counts)", / data-counts="[^"]*"/g],
  ["cards: figures the filters read", / data-(?:figures|t|vol|weight-g|weight-max|capacity-l|capacity-max|price|gpl|fabric-sort)="[^"]*"/g],
  ["cards: drawings", /<figure class="draw[\s\S]*?<\/figure>/g],
  ["cards: specifications", /<div class="card-specs">[\s\S]*?<\/div>(?=<p class="more|<div class="ataglance)/g],
  ["cards: at a glance", /<div class="ataglance">[\s\S]*?<\/div>/g],
  ["cards: points and reviews", /<div class="reviews">[\s\S]*?<\/div>(?=<div class="af"|<\/div>)/g],
  ["cards: top row", /<div class="card-head">[\s\S]*?<\/div><\/div>/g],
];
for (const [name, find] of parts) {
  const without = size(html.replace(find, ""));
  console.log(`  ${name}: ${largest.size[0] - without[0]} / ${largest.size[1] - without[1]}`);
}
