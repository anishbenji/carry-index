import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, matchesGlob, posix } from "node:path";
import { FABRIC_FILE } from "../../deploy/src/fabric-pages.ts";
import type { RouteBudgets, RouteType } from "../../deploy/src/route-budgets.ts";
import { parseRouteBudgets, ROUTE_BUDGETS_FILE } from "../../deploy/src/route-budgets.ts";
import { brotliSize, gzipSize } from "./compressed-sizes.ts";
import { BROTLI_EDGE_MARGIN_BYTES } from "./edge.ts";
import { listFiles } from "./files.ts";

/**
 * The per-page size check (ADR-0017 amendment of 4 Dec 2026): every built page is matched to one route type in
 * `packages/deploy/route-budgets.json` and judged on its own against that row, in gzip and in Brotli; every file a
 * per-file cap names is judged on its own too. A page that matches no route type, or more than one, fails.
 */

/** The built site; route-budget patterns are relative to it. */
export const SITE_DIR = "apps/web/dist/client";

export interface Compressed {
  gzip: number;
  brotli: number;
}

export interface RouteResult {
  ok: boolean;
  lines: string[];
}

/**
 * The size of `bytes` at the larger of size-limit's level and the edge's, per encoding: gzip 9 and 8, Brotli 11 and 4
 * (Cloudflare recompresses at gzip 8 or Brotli 4, see edge.ts), plus `BROTLI_EDGE_MARGIN_BYTES` on Brotli so local
 * checks do not pass a page that exceeds its budget on Cloudflare's live edge. Either level may be the larger, so both
 * are taken.
 */
export function compressed(bytes: Uint8Array | string): Compressed {
  const brotli = (quality: number) => brotliSize(bytes, quality);
  return {
    gzip: Math.max(gzipSize(bytes, 9), gzipSize(bytes, 8)),
    // Cloudflare serves Brotli 30-92 B larger than local node:zlib quality-4 output; see BROTLI_EDGE_MARGIN_BYTES.
    brotli: Math.max(brotli(11), brotli(4)) + BROTLI_EDGE_MARGIN_BYTES,
  };
}

/** The budgets at `root`, or the problems that stop them loading (a missing file is one). */
export function loadRouteBudgets(
  root: string,
): { ok: true; budgets: RouteBudgets } | { ok: false; problems: string[] } {
  const path = join(root, ROUTE_BUDGETS_FILE);
  if (!existsSync(path)) return { ok: false, problems: [`${ROUTE_BUDGETS_FILE}: missing`] };
  return parseRouteBudgets(readFileSync(path, "utf8"));
}

const LISTING_TYPES = new Set(["listing", "backpacks", "backpack-comparison", "directory", "collection"]);

/**
 * Where `budgets` go past ADR-0017 and its route-type, bag-page-limit, list-page-limit and nylon-makers-limit
 * amendments, or past the limit of /bags in ADR-0056's numbered-pages amendment, one line per breach naming the route
 * type or file cap; empty when they stay within. Changing a figure here needs a recorded decision.
 */
export function adr0017Problems(budgets: RouteBudgets): string[] {
  const problems: string[] = [];
  const atMost = (what: string, value: number | undefined, limit: number) => {
    if (value === undefined || value > limit)
      problems.push(`${what} is ${value ?? "missing"}, ADR-0017 allows ${limit}`);
  };
  const exactly = (what: string, value: unknown, wanted: unknown) => {
    if (value !== wanted) problems.push(`${what} is ${String(value)}, ADR-0017 sets ${String(wanted)}`);
  };
  const { routeTypes, files } = budgets;
  if (routeTypes.bag === undefined) problems.push("bag: no route type, ADR-0017 sets one");
  for (const [name, row] of Object.entries(routeTypes)) {
    if (LISTING_TYPES.has(name)) {
      exactly(`${name}: html`, row.html, name === "directory" ? 36_000 : 39_999);
      exactly(`${name}: failAt`, row.failAt, 1);
      atMost(`${name}: fold html`, row.fold?.html, 14_000);
      atMost(`${name}: javascript limit`, row.javascript.limit, 15_000);
      if (row.forecast === undefined) problems.push(`${name}: forecast is missing, ADR-0017 sets one`);
    } else if (name === "bag" || name === "nylon-makers") {
      exactly(`${name}: html`, row.html, name === "bag" ? 16_000 : 18_000);
      if (name === "nylon-makers") exactly(`${name}: pages`, row.pages.join(), "fabrics/nylon-makers.html");
      atMost(`${name}: failAt`, row.failAt, 1);
      atMost(`${name}: javascript limit`, row.javascript.limit, 8_000);
      exactly(`${name}: javascript counts`, row.javascript.counts, "widget-code-included");
    } else {
      atMost(`${name}: html`, row.html, 14_000);
      atMost(`${name}: failAt`, row.failAt, 1);
      atMost(`${name}: javascript limit`, row.javascript.limit, 8_000);
      exactly(`${name}: javascript counts`, row.javascript.counts, "widget-code-included");
    }
  }
  const cap = (pattern: string) => files.find((row) => row.files.includes(pattern))?.limit;
  atMost("fabrics/figures/*.svg: cap", cap("fabrics/figures/*.svg"), 2_400);
  atMost("drawings/**/*.svg: cap", cap("drawings/**/*.svg"), 74_500);
  return problems;
}

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const matchesAny = (file: string, patterns: readonly string[]): boolean =>
  patterns.some((pattern) => matchesGlob(file, pattern));

/**
 * Each page's route type. `pages` are relative to the built site. A page that matches no route type, or several, is a
 * problem: a page is never judged against a budget picked by the order of the rows.
 */
export function matchRouteTypes(
  pages: readonly string[],
  budgets: RouteBudgets,
): { types: Map<string, string>; problems: string[] } {
  const types = new Map<string, string>();
  const problems: string[] = [];
  for (const page of pages) {
    const matched = Object.entries(budgets.routeTypes)
      .filter(([, row]) => matchesAny(page, row.pages))
      .map(([name]) => name);
    const [only] = matched;
    if (matched.length === 1 && only !== undefined) types.set(page, only);
    else if (matched.length === 0) problems.push(`route size: ${page}: a built page that matches no route type`);
    else problems.push(`route size: ${page}: a built page that matches several route types (${matched.join(", ")})`);
  }
  return { types, problems };
}

/**
 * The most bytes a page of this route type may be, per encoding. A page fails at `failAt` of its HTML budget: when
 * `failAt < 1` (for example 0.9), the cutoff itself fails, so a 40 KB row at 0.9 passes at 35,999 B and fails at
 * 36,000 B. At `failAt = 1` the budget itself passes, as size-limit's rows held it (e.g. 39,999 B passes and
 * 40,000 B fails on the committed listing rows).
 */
export function largestPassingSize(row: RouteType): number {
  if (row.failAt >= 1) return row.html;
  // Rounded first so a share such as 0.9 cannot land a hair above a whole byte and move the cutoff.
  const cutoff = Math.ceil(Math.round(row.html * row.failAt * 1e6) / 1e6);
  return cutoff - 1;
}

/**
 * Every script element, with its attributes (quoted values may hold `>`) and body; `scriptKind` decides which run. The
 * body ends at `</script` followed by whitespace, `/` or `>`, whatever comes before the `>`, as the HTML tokenizer ends it.
 */
const SCRIPT = /<script\b((?:[^>"']|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/script(?=[\s/>])[^>]*>/gi;
/** One attribute at the current position: a name, then optionally `=` and a double-quoted, single-quoted or bare value. */
const ATTRIBUTE = /\s*([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/y;

/**
 * A tag's attributes read in order, as the HTML tokenizer reads them: names in lower case, a name with no value as "",
 * the first of a repeated name kept. A quoted value is one token, so `data-note='type="importmap"'` holds no `type`.
 */
function parseAttributes(text: string): Map<string, string> {
  const attributes = new Map<string, string>();
  let at = 0;
  while (at < text.length) {
    ATTRIBUTE.lastIndex = at;
    const match = ATTRIBUTE.exec(text);
    if (match === null || match[0].length === 0) {
      at += 1;
      continue;
    }
    const [whole, name = "", double, single, bare] = match;
    const key = name.toLowerCase();
    if (!attributes.has(key)) attributes.set(key, double ?? single ?? bare ?? "");
    at += whole.length;
  }
  return attributes;
}

const attributeValue = (name: string, attributes: string): string | undefined => parseAttributes(attributes).get(name);
/** The JavaScript MIME type essences in the HTML spec ("JavaScript MIME type"), each of which runs as a classic script. */
const JS_MIME_TYPES = new Set([
  "application/ecmascript",
  "application/javascript",
  "application/x-ecmascript",
  "application/x-javascript",
  "text/ecmascript",
  "text/javascript",
  "text/javascript1.0",
  "text/javascript1.1",
  "text/javascript1.2",
  "text/javascript1.3",
  "text/javascript1.4",
  "text/javascript1.5",
  "text/jscript",
  "text/livescript",
  "text/x-ecmascript",
  "text/x-javascript",
]);
/** The only types skipped: data blocks and rules that never run as script. */
const NON_SCRIPT_TYPES = new Set(["application/json", "application/ld+json", "importmap", "speculationrules"]);

/**
 * Whether a script element runs, from its `type`, failing closed: no type, an empty one, `module` or a JavaScript MIME
 * type runs (trimmed, any case, as browsers read it); a listed non-script type is skipped; anything else is `unknown`,
 * which the caller reports rather than counting as 0 B.
 */
function scriptKind(type: string | undefined): "runs" | "skip" | "unknown" {
  const value = type?.trim().toLowerCase() ?? "";
  if (value === "" || value === "module" || JS_MIME_TYPES.has(value)) return "runs";
  return NON_SCRIPT_TYPES.has(value) ? "skip" : "unknown";
}
/** A preload of a script: `<link rel="modulepreload" href>` or `<link rel="preload" as="script" href>`. */
const LINK = /<link\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;
/** A root-relative script the page names anywhere, such as the `import()` in the boot snippet. */
const NAMED_SCRIPT = /["'`(]\/((?:[\w.-]+\/)*[\w.-]+\.(?:m?js|json))(?=["'`)?#])/g;
/*
 * The import scan fails closed: it may read more imports than a file holds, never fewer. Each specifier it finds is then
 * either counted as a file or reported, so an import it reads wrongly fails the check rather than counting 0 B.
 * - `import … from "x"` and `export … from "x"`: anything but a semicolon between the keyword and `from`, so comments,
 *   quoted names, any identifier and any line break in the clause are crossed.
 * - `from "x"` alone, when `x` looks like a file (`./`, `../`, `/` or `.js`): catches a clause the first pattern stops
 *   in, such as a quoted name holding a semicolon, without reading prose such as "from 'Dyneema'".
 * - `import "x"`, anywhere.
 * - `import("x")` with a literal; any other `import(` is a dynamic import the check cannot follow, a problem.
 */
const IMPORT_FROM = /\b(?:import|export)\b[^;]*?\bfrom\s*(["'])([^"']*)\1/g;
const PATH_FROM = /\bfrom\s*(["'])((?:\.{1,2}\/|\/)[^"']*|[^"']*\.m?js)\1/g;
const BARE_IMPORT = /\bimport\s*(["'])([^"']*)\1/g;
const DYNAMIC_IMPORT = /\bimport\s*\(\s*(["'`])([^"'`]*)\1\s*\)/g;
const ANY_DYNAMIC_IMPORT = /\bimport\s*\(/g;

/**
 * The module specifiers `text` imports: always its static imports and re-exports; with `dynamic`, also its literal
 * `import()` calls, and a problem for each `import(` that is not one.
 */
function importSpecifiers(text: string, dynamic: boolean): { specifiers: string[]; problems: string[] } {
  const specifiers = [IMPORT_FROM, PATH_FROM, BARE_IMPORT].flatMap((pattern) =>
    [...text.matchAll(pattern)].map(([, , specifier = ""]) => specifier),
  );
  const problems: string[] = [];
  if (dynamic) {
    const literal = [...text.matchAll(DYNAMIC_IMPORT)];
    specifiers.push(...literal.map(([, , specifier = ""]) => specifier));
    const unfollowed = [...text.matchAll(ANY_DYNAMIC_IMPORT)].length - literal.length;
    if (unfollowed > 0) problems.push("a dynamic import the check cannot follow");
  }
  return { specifiers: [...new Set(specifiers)], problems };
}

/**
 * A script address resolved against the site-relative file at `from` (a page or a module), as a path relative to the
 * site, or undefined when it is not a file in the site: an absolute URL (`https:`, `data:`, `//host`), a bare module
 * name, or a relative path that climbs out of the site. A query or fragment is dropped.
 */
function resolveScript(address: string, from: string): string | undefined {
  const path = address.replace(/[?#].*$/, "");
  if (/^[a-z][a-z0-9+.-]*:/i.test(path) || path.startsWith("//")) return undefined;
  // A browser clamps `..` at the root of a root-relative path: `/../assets/x.js` is `/assets/x.js`.
  if (path.startsWith("/")) return posix.normalize(path).slice(1);
  if (!path.startsWith("./") && !path.startsWith("../") && from.endsWith(".js")) return undefined;
  const resolved = posix.normalize(posix.join(posix.dirname(from), path));
  return resolved.startsWith("../") || resolved === ".." ? undefined : resolved;
}

/**
 * The one other data file a page may name uncounted: the airline summary, on the `<main>` of a bag page or a list, whose
 * scripts fetch it and check it against `data-sri` when a reader comes near an airline result (owner, 22 Dec 2026).
 */
const AIRLINE_SUMMARY =
  /<main data-summary="\/(assets\/summary-([0-9a-f]{64})\.json)" data-sri="sha256-([A-Za-z0-9+/]{43}=)">/;
const AIRLINE_SUMMARY_TYPES: readonly string[] = ["bag", "backpacks"];
/**
 * The most the summary may be in each encoding, in bytes: 40 for each bag, never under 3,000 or over 10,000. It holds a
 * few counts for every bag, so it grows with the catalogue (owner, 22 Dec 2026). The site map lists the catalogue's bags,
 * so a stray page in the build adds nothing.
 */
export function airlineSummaryLimit(siteDir: string): number {
  const map = join(siteDir, "sitemap.xml");
  const bags = existsSync(map) ? readFileSync(map, "utf8").matchAll(/<loc>[^<]*(\/bags\/[a-z0-9-]+)<\/loc>/g) : [];
  return Math.min(10_000, Math.max(3000, 40 * new Set(Array.from(bags, ([, bag]) => bag)).size));
}

/**
 * `html` without the first airline summary address, and what is wrong with it: any other mention of the file, or of
 * another, is still counted as a script the page names.
 */
function withoutAirlineSummary(
  siteDir: string,
  html: string,
  cache: Map<string, Compressed>,
): { html: string; problems: string[] } {
  const [tag, file = "", hex, sri] = AIRLINE_SUMMARY.exec(html) ?? [];
  if (tag === undefined) return { html, problems: [] };
  const rest = html.replace(tag, "<main>");
  const path = join(siteDir, file);
  if (!existsSync(path))
    return { html: rest, problems: [`the airline summary the page names, /${file}, is not in the built site`] };
  const problems: string[] = [];
  const bytes = readFileSync(path);
  const digest = createHash("sha256").update(bytes).digest();
  if (digest.toString("hex") !== hex || digest.toString("base64") !== sri)
    problems.push(`/${file} does not match the digests in its name and data-sri`);
  const size = cache.get(file) ?? compressed(bytes);
  cache.set(file, size);
  const limit = airlineSummaryLimit(siteDir);
  if (Math.max(size.gzip, size.brotli) > limit) problems.push(`/${file} exceeds ${limit} B`);
  const summaries = readdirSync(join(siteDir, "assets")).filter((name) => matchesGlob(name, "summary-*.json"));
  if (summaries.length > 1) problems.push(`the built site has ${summaries.length} airline summaries, not one`);
  return { html: rest, problems };
}

/** The most the one data file of a page's weight chart may be in each encoding, in bytes (ADR-0017 chart amendments). */
const CHART_DATA_LIMIT = 14_000;
/**
 * The most the chart's popup may be in each encoding, in bytes: its script, styles included, and the one details file a
 * page's chart names. Neither loads before a reader uses the chart (owner, 28 Dec 2026).
 */
const CHART_POPUP_LIMIT = 5000;
const CHART_DETAILS_LIMIT = 10_000;
const CHART_POPUP = /^assets\/popup-[\w-]{8}\.js$/;
const CHART_FRAME =
  /<div id="vplot" data-src="\/(assets\/weight-chart-[\w-]{8}\.js)" data-json="\/(assets\/weight-chart-[a-f0-9]{8}\.json)"(?: data-integrity="[^"]*" data-details="\/(assets\/chart-details-[a-f0-9]{8}\.json)"(?: data-seal="([^"]*)")?)?/;
const mayHaveChart = (page: string): boolean =>
  ["backpacks.html", "slings.html", "pouches.html", "totes.html", "duffels.html"].includes(page) ||
  FABRIC_FILE.test(page);

/**
 * Holds each page's chart to one data file, so `CHART_DATA_LIMIT` covers all the chart data a page loads: a page with a
 * chart names one, once, in the chart's frame, and every one in the build belongs to such a page. A second file would
 * otherwise pass when it is small, or when only a script knows its address. The popup's details file is held the same
 * way, and to its digest: without either the chart's script goes on without the popup, and no reader is told.
 */
export function evaluateChartData(siteDir: string): RouteResult {
  const lines: string[] = [];
  const owned = new Set<string>();
  for (const page of listFiles(siteDir, ".", (name) => name.endsWith(".html"))) {
    const html = readFileSync(join(siteDir, page), "utf8");
    const charts = html.match(/\bid=["']?vplot\b/g)?.length ?? 0;
    const named = html.match(/\bweight-chart-[^\s"'`<>()?#]*\.json/g)?.length ?? 0;
    const details = html.match(/\bchart-details-[^\s"'`<>()?#]*\.json/g)?.length ?? 0;
    if (charts === 0 && named === 0 && details === 0) continue;
    const [, , file, popup, seal] = CHART_FRAME.exec(html) ?? [];
    if (!mayHaveChart(page)) {
      lines.push(
        `chart data: ${page}: only /backpacks, /slings, /pouches, /totes, /duffels and the fabric pages may have a chart: FAIL`,
      );
      continue;
    }
    if (file !== undefined) owned.add(file);
    if (charts !== 1 || named !== 1 || file === undefined)
      lines.push(
        `chart data: ${page}: ${charts} chart(s) naming ${named} data file(s), not one naming one in its frame: FAIL`,
      );
    if (popup !== undefined) owned.add(popup);
    if (popup === undefined || details !== 1)
      lines.push(`chart details: ${page}: names ${details} details file(s), not one in its chart's frame: FAIL`);
    else if (!existsSync(join(siteDir, popup))) lines.push(`chart details: ${page}: /${popup} is missing: FAIL`);
    else if (
      seal !==
      `sha256-${createHash("sha256")
        .update(readFileSync(join(siteDir, popup)))
        .digest("base64")}`
    )
      lines.push(`chart details: ${page}: its data-seal is not the digest of /${popup}: FAIL`);
  }
  const reports: string[] = [];
  for (const [kind, name, limit] of [
    ["chart data", /^weight-chart-.*\.json$/, CHART_DATA_LIMIT],
    ["chart details", /^chart-details-.*\.json$/, CHART_DETAILS_LIMIT],
  ] as const) {
    const files = listFiles(siteDir, ".", (file) => name.test(file));
    for (const file of files) if (!owned.has(file)) lines.push(`${kind}: /${file} belongs to no chart: FAIL`);
    if (files.length === 0) continue;
    const sizes = files.map((file) => {
      const { gzip, brotli } = compressed(readFileSync(join(siteDir, file)));
      return Math.max(gzip, brotli);
    });
    reports.push(
      `${kind}: ${files.length} file(s), largest ${Math.max(...sizes)} B, limit ${limit} B a page, ` +
        `together ${sizes.reduce((sum, size) => sum + size, 0)} B`,
    );
  }
  return { ok: lines.length === 0, lines: [...lines, ...reports] };
}

/**
 * The JavaScript the page at `page` (relative to the site) loads, compressed: each inline script and each script file
 * on its own, summed per encoding. Files are the ones the page names (a `src`, a script preload, a root-relative path in
 * its markup, an import in an inline script), resolved against the page's folder, and, transitively, their static
 * imports, resolved against their own; with `widget-code-included`, also every module they can load with `import()`.
 * A script from outside the site, or named but missing from it, is a problem, never 0 B. `type` is the page's route type.
 */
export function pageScripts(
  siteDir: string,
  page: string,
  html: string,
  counts: RouteType["javascript"]["counts"],
  cache: Map<string, Compressed> = new Map(),
  type = "",
): { size: Compressed; files: string[]; problems: string[] } {
  const size: Compressed = { gzip: 0, brotli: 0 };
  const queue: { address: string; from: string }[] = [];
  const problems: string[] = [];
  if (AIRLINE_SUMMARY_TYPES.includes(type)) {
    const summary = withoutAirlineSummary(siteDir, html, cache);
    html = summary.html;
    problems.push(...summary.problems);
  }
  // Only the deferred URLs in the chart frame qualify, and the popup the chart's script loads with `import()`. A
  // preload, script tag, static import or other reference to the same file still goes through the ordinary queue.
  const frame = mayHaveChart(page) && CHART_FRAME.exec(html);
  if (frame) {
    const template = `<template data-plot><script type="module" src="/${frame[1]}"></script><script type="module" src="/${frame[1]}#retry"></script></template>`;
    html = html.replace(template, "");
  }
  for (const [, attributes = "", body = ""] of html.matchAll(SCRIPT)) {
    const type = attributeValue("type", attributes);
    const kind = scriptKind(type);
    if (kind === "skip") continue;
    if (kind === "unknown") {
      problems.push(`a script of type ${JSON.stringify(type?.trim().toLowerCase())}, which the check cannot classify`);
      continue;
    }
    const src = attributeValue("src", attributes);
    if (src !== undefined) {
      queue.push({ address: src, from: page });
      continue;
    }
    if (body.trim() === "") continue;
    const inline = compressed(body);
    size.gzip += inline.gzip;
    size.brotli += inline.brotli;
    // An inline script's imports all run without a widget opening: the boot snippet's `import()` loads the controls.
    const imports = importSpecifiers(body, true);
    for (const specifier of imports.specifiers) queue.push({ address: specifier, from: page });
    problems.push(...imports.problems);
  }
  for (const [, attributes = ""] of html.matchAll(LINK)) {
    const rel = attributeValue("rel", attributes)?.toLowerCase().split(/\s+/) ?? [];
    const preloadsScript =
      rel.includes("modulepreload") || (rel.includes("preload") && attributeValue("as", attributes) === "script");
    const href = attributeValue("href", attributes);
    if (preloadsScript && href !== undefined) queue.push({ address: href, from: page });
  }
  if (frame) {
    const apart: [file: string | undefined, limit: number][] = [
      [frame[1], 11000],
      [frame[2], CHART_DATA_LIMIT],
    ];
    if (frame[3]) apart.push([frame[3], CHART_DETAILS_LIMIT]);
    for (const [file, limit] of apart) {
      if (!file || !existsSync(join(siteDir, file))) {
        problems.push(`missing weight chart asset ${file}`);
        continue;
      }
      const bytes = readFileSync(join(siteDir, file));
      const size = compressed(bytes);
      if (Math.max(size.gzip, size.brotli) > limit) problems.push(`${file} exceeds ${limit} B`);
      if (!file.endsWith(".js")) continue;
      const text = bytes.toString("utf8");
      const imports = importSpecifiers(text, true);
      problems.push(...imports.problems);
      const early = new Set(importSpecifiers(text, false).specifiers.map((address) => resolveScript(address, file)));
      const popup =
        file === frame[1]
          ? imports.specifiers
              .map((address) => resolveScript(address, file))
              .find((script) => script !== undefined && CHART_POPUP.test(script) && !early.has(script))
          : undefined;
      if (popup !== undefined) apart.push([popup, CHART_POPUP_LIMIT]);
      for (const address of imports.specifiers)
        if (popup === undefined || resolveScript(address, file) !== popup) queue.push({ address, from: file });
    }
  }
  for (const [, file = ""] of (frame ? html.replace(frame[0], "") : html).matchAll(NAMED_SCRIPT))
    queue.push({ address: `/${file}`, from: page });
  const seen = new Set<string>();
  const outside = new Set<string>();
  while (queue.length > 0) {
    const { address, from } = queue.shift() ?? { address: "", from: page };
    const file = resolveScript(address, from);
    if (file === undefined) {
      if (!outside.has(address)) problems.push(`loads a script from outside the built site, ${address}`);
      outside.add(address);
      continue;
    }
    if (seen.has(file)) continue;
    seen.add(file);
    const path = join(siteDir, file);
    if (!existsSync(path)) {
      problems.push(`a script the page loads, /${file}, is not in the built site`);
      continue;
    }
    const bytes = readFileSync(path);
    const known = cache.get(file) ?? compressed(bytes);
    cache.set(file, known);
    size.gzip += known.gzip;
    size.brotli += known.brotli;
    const text = bytes.toString("utf8");
    const imports = importSpecifiers(text, counts === "widget-code-included");
    for (const specifier of imports.specifiers) queue.push({ address: specifier, from: file });
    for (const problem of imports.problems) problems.push(`${problem}, in /${file}`);
  }
  return { size, files: [...seen].sort(byCodeUnit), problems };
}

/** One start tag found in a page, with the span of its whole element. */
interface Element {
  tag: string;
  start: number;
  end: number;
  openTag: string;
}

/** A tag, or a whole comment, whose text holds no tags. */
const TAG = /<!--[\s\S]*?--!?>|<(\/?)([a-zA-Z][\w:-]*)(?:\s[^>]*)?>/g;
const VOID = /^(?:area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/;
/**
 * What a list's pages leave out (`apps/web/build/end-tags.ts`): an open element whose end tag HTML makes optional, and
 * the start tags that end it. The end tag of any element around it ends it too.
 */
const ENDED_BY: Readonly<Record<string, RegExp>> = {
  li: /^li$/,
  dt: /^d[td]$/,
  dd: /^d[td]$/,
  p: /^(?:address|article|aside|blockquote|details|dialog|div|dl|fieldset|figcaption|figure|footer|form|h[1-6]|header|hgroup|hr|main|menu|nav|ol|p|pre|section|table|ul)$/,
  tr: /^tr$/,
};

/**
 * Every element whose start tag passes `accept`, with the span up to its end tag, or up to the tag that ends it where
 * its own is left out. A self-closing or void tag, or one nothing ends, spans only itself.
 */
function elements(html: string, accept: (openTag: string, tag: string) => boolean): Element[] {
  const found: Element[] = [];
  const open: { tag: string; element?: Element }[] = [];
  const close = (end: number): void => {
    const element = open.pop()?.element;
    if (element) element.end = end;
  };
  for (const match of html.matchAll(TAG)) {
    const [openTag, slash, name] = match;
    if (name === undefined) continue;
    const tag = name.toLowerCase();
    const start = match.index;
    if (slash) {
      const at = open.findLastIndex((el) => el.tag === tag);
      if (at < 0) continue;
      while (open.length > at + 1) close(start);
      close(start + openTag.length);
      continue;
    }
    // `<li><p>a<li>` ends both. Anything else inside the element, such as a cell or a list, keeps it open.
    let ended = open.length;
    for (let at = open.length - 1; ENDED_BY[open[at]?.tag ?? ""]; at--)
      if (ENDED_BY[open[at]?.tag ?? ""]?.test(tag)) ended = at;
    while (open.length > ended) close(start);
    const element = accept(openTag, tag) ? { tag, start, end: start + openTag.length, openTag } : undefined;
    if (element) found.push(element);
    if (!openTag.endsWith("/>") && !VOID.test(tag)) open.push(element ? { tag, element } : { tag });
  }
  return found;
}

/** `html` without the given spans; overlapping or nested spans are removed once. */
function without(html: string, spans: readonly { start: number; end: number }[]): string {
  const sorted = [...spans].sort((a, b) => a.start - b.start);
  let out = "";
  let at = 0;
  for (const { start, end } of sorted) {
    if (end <= at) continue;
    out += html.slice(at, Math.max(at, start));
    at = end;
  }
  return out + html.slice(at);
}

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const attribute = (name: string, value: string): RegExp => new RegExp(`\\s${name}="${escapeRegExp(value)}"`);

/**
 * The parts of a listing page one item adds: its card (the element carrying `data-model="<id>"`), its chart points
 * (`data-m="<id>"`) and its comparison-table rows (each `<tr>` linking to the item's page, `/<folder>/<id>`).
 */
function itemSpans(html: string, id: string): Element[] {
  const card = attribute("data-model", id);
  const point = attribute("data-m", id);
  const link = new RegExp(`href="/[a-z0-9-]+/${escapeRegExp(id)}"`);
  return [
    ...elements(html, (openTag) => card.test(openTag) || point.test(openTag)),
    ...elements(html, (_openTag, tag) => tag.toLowerCase() === "tr").filter((row) =>
      link.test(html.slice(row.start, row.end)),
    ),
  ];
}

/**
 * The forecast line for a listing (decision 4): the most bytes one item adds (card, table rows and chart points,
 * measured by removing each item in turn and recompressing), how many more such items fit under the page's failing
 * size, and the bytes of the drawings its cards show before a switch is used.
 */
export function forecastLine(
  siteDir: string,
  page: string,
  html: string,
  row: RouteType,
  firstViewDrawings: readonly string[],
): { line: string; problems: string[] } {
  const full = compressed(html);
  const ids = [...new Set([...html.matchAll(/\sdata-model="([^"]+)"/g)].map(([, id = ""]) => id))].sort(byCodeUnit);
  const marginal: Compressed = { gzip: 0, brotli: 0 };
  for (const id of ids) {
    const rest = compressed(without(html, itemSpans(html, id)));
    marginal.gzip = Math.max(marginal.gzip, full.gzip - rest.gzip);
    marginal.brotli = Math.max(marginal.brotli, full.brotli - rest.brotli);
  }
  const limit = largestPassingSize(row);
  const roomFor = (encoding: keyof Compressed): number =>
    marginal[encoding] > 0 ? Math.max(0, Math.floor((limit - full[encoding]) / marginal[encoding])) : 0;
  const drawings = [...new Set([...html.matchAll(/["'(]\/(drawings\/[^"'()\s]+\.svg)/g)].map(([, file = ""]) => file))]
    .filter((file) => matchesAny(file, firstViewDrawings))
    .sort(byCodeUnit);
  const drawn: Compressed = { gzip: 0, brotli: 0 };
  const problems: string[] = [];
  for (const file of drawings) {
    const path = join(siteDir, file);
    if (!existsSync(path)) {
      problems.push(`forecast: ${page}: a drawing the page shows, /${file}, is not in the built site`);
      continue;
    }
    const size = compressed(readFileSync(path));
    drawn.gzip += size.gzip;
    drawn.brotli += size.brotli;
  }
  const itemsFit =
    ids.length === 0 ? "no items found" : `${Math.min(roomFor("gzip"), roomFor("brotli"))} more item(s) fit`;
  return {
    line:
      `forecast: ${page}: ${ids.length} item(s); one item adds up to gzip ${marginal.gzip} B, brotli ${marginal.brotli} B; ` +
      `page gzip ${full.gzip} B, brotli ${full.brotli} B of the ${limit} B the page may be: ${itemsFit}; ` +
      `first-view drawings (${drawings.length}): gzip ${drawn.gzip} B, brotli ${drawn.brotli} B`,
    problems,
  };
}

/**
 * Judges the built site at `root`/apps/web/dist/client against the route budgets: each page's HTML (and a listing's
 * fold) and JavaScript, every file under a per-file cap, and a forecast line per listing. Fails on a malformed budget
 * file, a page with no single route type, a missing fold marker, a missing script and a per-file cap that matches no
 * file.
 */
export function evaluateRouteBudgets(root: string): RouteResult {
  const loaded = loadRouteBudgets(root);
  if (!loaded.ok) return { ok: false, lines: loaded.problems };
  const { budgets } = loaded;
  const siteDir = join(root, SITE_DIR);
  const pages = listFiles(siteDir, ".", (name) => name.endsWith(".html"));
  if (pages.length === 0) return { ok: false, lines: [`route size: ${SITE_DIR} holds no page; build first`] };
  const { types, problems } = matchRouteTypes(pages, budgets);
  const lines: string[] = [...problems];
  let ok = problems.length === 0;
  const fail = (line: string): void => {
    ok = false;
    lines.push(line);
  };
  const report = (pass: boolean, line: string): void =>
    pass ? void lines.push(`${line}: pass`) : fail(`${line}: FAIL`);
  const scriptCache = new Map<string, Compressed>();
  const forecasts: string[] = [];
  for (const page of pages) {
    const type = types.get(page);
    const row = type === undefined ? undefined : budgets.routeTypes[type];
    if (type === undefined || row === undefined) continue;
    const html = readFileSync(join(siteDir, page), "utf8");
    const size = compressed(html);
    const limit = largestPassingSize(row);
    const share = row.failAt < 1 ? `, failing at ${Math.round(row.failAt * 100)}% of ${row.html} B` : "";
    report(
      size.gzip <= limit && size.brotli <= limit,
      `route size: ${page} (${type}): HTML gzip ${size.gzip} B, brotli ${size.brotli} B, limit ${limit} B${share}`,
    );
    if (row.fold !== undefined) {
      const at = html.indexOf(row.fold.before);
      if (at < 0) {
        fail(
          `route size: ${page} (${type}): the fold marker ${JSON.stringify(row.fold.before)} is not in the page: FAIL`,
        );
      } else {
        const fold = compressed(html.slice(0, at));
        report(
          fold.gzip <= row.fold.html && fold.brotli <= row.fold.html,
          `route size: ${page} (${type}): above the fold gzip ${fold.gzip} B, brotli ${fold.brotli} B, limit ${row.fold.html} B`,
        );
      }
    }
    const js = pageScripts(siteDir, page, html, row.javascript.counts, scriptCache, type);
    for (const problem of js.problems) fail(`route size: ${page} (${type}): ${problem}: FAIL`);
    report(
      js.size.gzip <= row.javascript.limit && js.size.brotli <= row.javascript.limit,
      `route size: ${page} (${type}): JavaScript ${row.javascript.counts} gzip ${js.size.gzip} B, brotli ${js.size.brotli} B, limit ${row.javascript.limit} B`,
    );
    if (row.forecast !== undefined) {
      const forecast = forecastLine(siteDir, page, html, row, row.forecast.firstViewDrawings);
      forecasts.push(forecast.line);
      for (const problem of forecast.problems) fail(`${problem}: FAIL`);
    }
  }
  const files = listFiles(siteDir, ".", () => true);
  for (const cap of budgets.files) {
    const label = cap.files.join(", ");
    const matched = files.filter((file) => matchesAny(file, cap.files));
    if (matched.length === 0) {
      fail(`file size: ${label}: matches no file; failing`);
      continue;
    }
    let largest = { file: "", size: 0 };
    for (const file of matched) {
      const { gzip, brotli } = compressed(readFileSync(join(siteDir, file)));
      const size = Math.max(gzip, brotli);
      if (size > cap.limit) fail(`file size: ${file}: ${size} B, limit ${cap.limit} B: FAIL`);
      if (size > largest.size) largest = { file, size };
    }
    lines.push(
      `file size: ${label}: ${matched.length} file(s), largest ${largest.file} ${largest.size} B, limit ${cap.limit} B each`,
    );
  }
  const charts = evaluateChartData(siteDir);
  return { ok: ok && charts.ok, lines: [...lines, ...charts.lines, ...forecasts] };
}
