import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import type { CatalogueExport } from "@cj/schema";
import type { DrawingSet } from "../src/drawings.ts";
import type { StaticPage } from "../src/render.tsx";
import { bagFile, HOME_REDIRECT, LISTING_FILE, NOT_FOUND_FILE } from "../src/routes.ts";
import { cspPolicy, inlineHashes, withCsp } from "./csp.ts";

/**
 * N2 (ADR-0017): the whole site's CSS under 10 KB compressed, read as 10,000 bytes at the levels Cloudflare
 * recompresses at the edge, Brotli 4 or gzip 8, whichever is larger (as `packages/checks/src/edge.ts` measures).
 */
export const CSS_BUDGET_BYTES = 10_000;

/** The larger of a text's Brotli 4 and gzip 8 sizes: what the edge may send. */
export function edgeBytes(text: string): number {
  const brotli = brotliCompressSync(text, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } }).length;
  return Math.max(brotli, gzipSync(text, { level: 8 }).length);
}

const SITE = "Carry Journal";

/**
 * Where a build's catalogue export goes: beside its output folder, as the build-graph report is
 * (`<outDir>.catalogue.json`), so a build with another `--outDir` never writes into this checkout's `dist/`.
 */
export function cataloguePath(outDir: string): string {
  return `${outDir.replace(/\/+$/, "")}.catalogue.json`;
}

export interface PageSpec {
  file: string;
  title: string;
  description: string;
  page: StaticPage;
}

/**
 * Every page of the site: the listing, one page per model, and the 404 page. Throws on a slug used twice. `drawings`
 * holds each model's line drawings by slug; a model without one shows none.
 */
export function sitePages(catalogue: CatalogueExport, drawings: Readonly<Record<string, DrawingSet>> = {}): PageSpec[] {
  const slugs = new Set<string>();
  const bags = catalogue.models.map((model): PageSpec => {
    if (slugs.has(model.slug)) throw new Error(`two models share the slug ${model.slug}`);
    slugs.add(model.slug);
    return {
      file: bagFile(model.slug),
      title: `${model.brand} ${model.name} · ${SITE}`,
      description: `Weight, capacity and fabric of every build of the ${model.brand} ${model.name}.`,
      page: { kind: "bag", model, drawing: drawings[model.slug] },
    };
  });
  return [
    {
      file: LISTING_FILE,
      title: `UHMWPE backpacks · ${SITE}`,
      description: "EDC and travel backpacks in UHMWPE fabrics, with each build's weight, capacity and fabric.",
      // The section's builds only (G2); every build still has its bag page.
      page: { kind: "listing", models: catalogue.listing, drawings },
    },
    ...bags,
    {
      file: NOT_FOUND_FILE,
      title: `Page not found · ${SITE}`,
      description: "There is no Carry Journal page at this address.",
      page: { kind: "notFound" },
    },
  ];
}

const escapeHtml = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * A complete page: metadata, the site stylesheet inlined (ADR-0018), and the rendered body. No script. Throws if the
 * stylesheet holds `</style`, which would end its element early and let the rest be read as markup.
 */
export function documentHtml(options: { title: string; description: string; body: string; css: string }): string {
  if (/<\/style/i.test(options.css)) throw new Error("the stylesheet holds </style and cannot be inlined");
  const head = [
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="color-scheme" content="light dark">',
    `<title>${escapeHtml(options.title)}</title>`,
    `<meta name="description" content="${escapeHtml(options.description)}">`,
    '<link rel="icon" href="/favicon.svg" type="image/svg+xml">',
    `<style>${options.css}</style>`,
  ].join("");
  return `<!DOCTYPE html><html lang="en"><head>${head}</head><body>${options.body}</body></html>`;
}

/**
 * Renders every page into its document, checks that one CSP hash set covers them all (the build fails otherwise:
 * `_headers` cannot give a page its own policy, and the 404 page is served for every unknown path), and writes
 * `_headers` with that policy, and `_redirects` with the home redirect. Fails if the stylesheet is over the CSS
 * budget.
 */
export function assembleSite(options: {
  pages: readonly PageSpec[];
  renderBody: (page: StaticPage) => string;
  css: string;
  headers: string;
  /** Other files to ship as they are, by site path (the cleaned drawings). */
  assets?: ReadonlyMap<string, string>;
}): { files: Map<string, string>; policy: string } {
  const cssBytes = edgeBytes(options.css);
  if (cssBytes > CSS_BUDGET_BYTES) {
    throw new Error(`the stylesheet is ${cssBytes} B at edge compression, over the 10 KB whole-site CSS budget (N2)`);
  }
  const files = new Map<string, string>();
  const sets = new Set<string>();
  let hashes = { scripts: [] as string[], styles: [] as string[] };
  for (const spec of options.pages) {
    if (files.has(spec.file)) throw new Error(`two pages write ${spec.file}`);
    const html = documentHtml({ ...spec, body: options.renderBody(spec.page), css: options.css });
    files.set(spec.file, html);
    hashes = inlineHashes(html);
    sets.add(JSON.stringify(hashes));
  }
  if (sets.size !== 1) throw new Error(`pages need different CSP hash sets: ${[...sets].join(" | ")}`);
  for (const [file, text] of options.assets ?? []) {
    if (files.has(file)) throw new Error(`two files write ${file}`);
    files.set(file, text);
  }
  const policy = cspPolicy(hashes);
  files.set("_headers", withCsp(options.headers, policy));
  files.set("_redirects", HOME_REDIRECT);
  return { files, policy };
}
