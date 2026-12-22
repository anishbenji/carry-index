/**
 * The largest page of each kind and each shared file against its limit, for one or more built copies.
 *
 *   bun tools/scale/bytes.ts <checkout> [<checkout> …]     a checkout with a build, such as . or .scale/1000
 *
 * It measures as `bun run size` does (`compressed`: the larger of the build's and the edge's levels), but skips that
 * check's forecast, which compresses every list once per bag, so 1,000 bags take seconds, not many minutes.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import { airlineSummaryLimit, compressed, pageScripts } from "../../packages/checks/src/route-budgets.ts";

const files = (dir: string, at = ""): string[] =>
  readdirSync(join(dir, at), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(dir, join(at, entry.name)) : [join(at, entry.name)],
  );

const PAGES: [name: string, test: RegExp, limit: number][] = [
  ["home", /^index\.html$/, 14_000],
  ["bag page", /^bags\/.*\.html$/, 16_000],
  ["backpacks, page 1", /^backpacks\.html$/, 39_999],
  ["backpacks, later pages", /^backpacks\/page\//, 39_999],
  ["UHMWPE backpacks", /^backpacks\/uhmwpe(?:\/page\/.*)?\.html$/, 39_999],
  ["slings", /^slings(?:\/page\/.*)?\.html$/, 39_999],
  ["pouches", /^pouches(?:\/page\/.*)?\.html$/, 39_999],
  ["backpacks/compare", /^backpacks\/compare\.html$/, 39_999],
  ["slings/compare", /^slings\/compare\.html$/, 39_999],
  ["/bags", /^bags\.html$/, 39_999],
  ["/sources", /^sources\.html$/, 14_000],
  ["fabric notes", /^fabrics(?:\/[a-z-]+)?\.html$/, 14_000],
];
const ASSETS: [name: string, test: RegExp, limit: number | null][] = [
  ["airline summary (40 a bag, 3,000 to 10,000)", /^assets\/summary-/, null],
  ["airline rules", /^assets\/rules-/, null],
  ["chart data", /^assets\/weight-chart-.*\.json$/, 14_000],
  ["chart names", /^assets\/chart-names-/, null],
  ["chart picture", /^assets\/weight-still-/, null],
  ["list index", /^assets\/(?:list|later-index)-[0-9a-f]{8}\.json$/, null],
  ["other cards, one file", /^assets\/later-data-/, null],
  ["one card", /^assets\/card-/, null],
  ["sitemap", /^sitemap\.xml$/, null],
];
const rows = new Map<string, string[]>();
const put = (name: string, value: string) => rows.set(name, [...(rows.get(name) ?? []), value]);
const checkouts = process.argv.slice(2);
for (const checkout of checkouts) {
  const site = join(checkout, "apps/web/dist/client");
  const all = files(site);
  const measure = (list: string[]) => {
    // The heaviest by its own bytes is the heaviest compressed too, near enough: measure the ten largest.
    const top = list
      .map((file) => ({ file, raw: statSync(join(site, file)).size }))
      .sort((a, b) => b.raw - a.raw)
      // A file of megabytes is measured once and at the edge's levels only: the build's highest level takes minutes.
      .filter(({ raw }, i) => i < (raw > 1_000_000 ? 1 : 6))
      .map(({ file, raw }) => {
        const bytes = readFileSync(join(site, file));
        if (raw <= 1_000_000) return { file, raw, ...compressed(bytes) };
        const brotli = brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } }).length;
        return { file, raw, gzip: gzipSync(bytes, { level: 8 }).length, brotli };
      });
    return top.sort((a, b) => Math.max(b.gzip, b.brotli) - Math.max(a.gzip, a.brotli))[0];
  };
  for (const [name, test, fixed] of [...PAGES, ...ASSETS]) {
    const limit = name.startsWith("airline summary") ? airlineSummaryLimit(site) : fixed;
    const most = measure(all.filter((file) => test.test(file)));
    const over = most && limit && Math.max(most.gzip, most.brotli) > limit ? " OVER" : "";
    put(`${name}${fixed ? ` (≤ ${fixed})` : ""}`, most ? `${most.brotli} / ${most.gzip}${over}` : "–");
  }
  for (const [name, page] of [
    ["list scripts", "backpacks.html"],
    ["sling scripts", "slings.html"],
    ["/bags scripts", "bags.html"],
  ] as const) {
    const { size, problems } = pageScripts(site, page, readFileSync(join(site, page), "utf8"), "before-widget-opens", new Map(), page === "bags.html" ? "" : "backpacks");
    const over = Math.max(size.gzip, size.brotli) > 15_000 ? " OVER" : "";
    put(`${name} (≤ 15000)`, `${size.brotli} / ${size.gzip}${over}${problems.length ? ` (${problems.length} problems)` : ""}`);
  }
  const sheets = join(checkout, "apps/web/dist/client.sheets");
  if (existsSync(sheets)) {
    const sizes = readdirSync(sheets).map((file) => ({ file, ...compressed(readFileSync(join(sheets, file))) }));
    const most = sizes.sort((a, b) => Math.max(b.gzip, b.brotli) - Math.max(a.gzip, a.brotli))[0];
    if (most) put("largest stylesheet (≤ 10000)", `${most.brotli} / ${most.gzip} ${most.file}${Math.max(most.brotli, most.gzip) > 10_000 ? " OVER" : ""}`);
  }
  const bytes = all.reduce((sum, file) => sum + statSync(join(site, file)).size, 0);
  put("files (gate ≤ 10000, free plan ≤ 20000)", `${all.length}${all.length > 10_000 ? " OVER" : ""}`);
  put("size, MB (gate ≤ 209.7)", `${(bytes / 1e6).toFixed(1)}${bytes > 200 * 1024 * 1024 ? " OVER" : ""}`);
  const big = all.filter((file) => statSync(join(site, file)).size > 2 * 1024 * 1024).length;
  put("files over the gate's 2 MiB each", String(big));
}
console.log(`| Brotli / gzip bytes | ${checkouts.join(" | ")} |\n|${"---|".repeat(checkouts.length + 1)}`);
for (const [name, values] of rows) console.log(`| ${name} | ${values.join(" | ")} |`);
