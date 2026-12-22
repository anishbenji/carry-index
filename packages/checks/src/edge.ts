import { globSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import { listFiles } from "./files.ts";

/**
 * The compression levels Cloudflare documents for recompressing at the edge: Brotli level 4 or gzip level 8,
 * depending on the visitor's Accept-Encoding (blog.cloudflare.com/this-is-brotli-from-origin). size-limit can only
 * measure gzip level 9 and Brotli quality 11, so this measures the two edge levels itself.
 */
const GZIP_LEVEL = 8;
const BROTLI_QUALITY = 4;

/**
 * Safety margin added to local one-shot Brotli measurements before comparing against budgets. Cloudflare's live edge
 * streams Brotli compression with unpublished chunking/window behaviour and serves 30-92 B more than local node:zlib
 * quality-4 output; adding 100 B closes that gap honestly without guessing internal edge encoder parameters.
 */
export const BROTLI_EDGE_MARGIN_BYTES = 100;

const BUILT_SHEETS_DIR = "apps/web/dist/client.sheets";
const BUILT_CLIENT_DIR = "apps/web/dist/client";

export interface EdgeResult {
  ok: boolean;
  lines: string[];
}

const normalizePath = (file: string): string => file.split(sep).join("/");

/**
 * Measures every root `size-limit` target at Cloudflare's edge levels (with `BROTLI_EDGE_MARGIN_BYTES` per compressed
 * file for Brotli) and fails any target whose larger edge size exceeds its limit. Together with size-limit's own gzip
 * and Brotli checks, a target passes only if the largest measured value is within the limit. A target whose pattern
 * matches no file fails. A target with `gzip: false` and `brotli: false` (the WOFF2 font, Brotli-compressed inside and
 * served as stored) is measured uncompressed, as size-limit measures it (35 r18, P2).
 */
export function evaluateEdgeSizes(root: string): EdgeResult {
  const pkg: unknown = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const raw = typeof pkg === "object" && pkg !== null ? (pkg as { "size-limit"?: unknown })["size-limit"] : undefined;
  const targets = Array.isArray(raw) ? raw : [];
  const lines: string[] = [];
  let ok = true;
  for (const target of targets) {
    const {
      name,
      path,
      limit,
      gzip: gzipped,
      brotli: brotlied,
    } = (typeof target === "object" && target !== null ? target : {}) as {
      name?: unknown;
      path?: unknown;
      limit?: unknown;
      gzip?: unknown;
      brotli?: unknown;
    };
    const label = typeof name === "string" ? name : String(path);
    const max = typeof limit === "string" ? parseLimit(limit) : undefined;
    const globs = (Array.isArray(path) ? path : [path]).filter((p): p is string => typeof p === "string");
    const matchedByGlob = globs.map((glob) => globSync(glob, { cwd: root }).map(normalizePath));
    const missingGlob = globs.find((_, index) => (matchedByGlob[index]?.length ?? 0) === 0);
    const files = [...new Set(matchedByGlob.flat())].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    if (max === undefined || files.length === 0 || missingGlob !== undefined) {
      const reason =
        max === undefined
          ? "has no readable limit"
          : missingGlob !== undefined && globs.length > 1
            ? `pattern ${missingGlob} matches no file`
            : "matches no file";
      lines.push(`edge size: ${label}: ${reason}; failing`);
      ok = false;
      continue;
    }
    if (gzipped === false && brotlied === false) {
      const stored = files.reduce((sum, file) => sum + readFileSync(join(root, file)).length, 0);
      const pass = stored <= max;
      if (!pass) ok = false;
      lines.push(`edge size: ${label}: uncompressed: ${stored} B, limit ${max} B: ${pass ? "pass" : "FAIL"}`);
      continue;
    }
    let gzip = 0;
    let brotli = 0;
    for (const file of files) {
      const bytes = readFileSync(join(root, file));
      gzip += gzipSync(bytes, { level: GZIP_LEVEL }).length;
      brotli += brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: BROTLI_QUALITY } }).length;
    }
    // Each file is served as its own edge response, so each carries up to one edge-Brotli margin.
    const brotliMargin = files.length * BROTLI_EDGE_MARGIN_BYTES;
    const largest = Math.max(gzip, brotli + brotliMargin);
    const pass = largest <= max;
    if (!pass) ok = false;
    lines.push(
      `edge size: ${label}: gzip ${GZIP_LEVEL}: ${gzip} B, brotli ${BROTLI_QUALITY}: ${brotli} B (+${brotliMargin} B margin), limit ${max} B: ${pass ? "pass" : "FAIL"}`,
    );
  }
  return { ok, lines };
}

/**
 * Holds every file a root `size-limit-each-file` row matches to that row's limit, each file on its own, at the
 * largest of size-limit's levels (gzip 9, Brotli 11) and the edge's (gzip 8, Brotli 4), plus `BROTLI_EDGE_MARGIN_BYTES`
 * on Brotli. size-limit can only sum the files a glob matches, so a per-file limit needs its own key (size-limit
 * refuses unknown keys in its rows). A row that matches no file or has no readable limit fails; no key passes.
 */
export function evaluateEachFileSizes(root: string): EdgeResult {
  const pkg: unknown = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const raw =
    typeof pkg === "object" && pkg !== null
      ? (pkg as { "size-limit-each-file"?: unknown })["size-limit-each-file"]
      : undefined;
  if (raw === undefined) return { ok: true, lines: ["each-file size: no rows"] };
  if (!Array.isArray(raw))
    return { ok: false, lines: ['each-file size: "size-limit-each-file" is not a list; failing'] };
  const lines: string[] = [];
  let ok = true;
  for (const row of raw) {
    const { name, path, limit } = (typeof row === "object" && row !== null ? row : {}) as {
      name?: unknown;
      path?: unknown;
      limit?: unknown;
    };
    const label = typeof name === "string" ? name : String(path);
    const max = typeof limit === "string" ? parseLimit(limit) : undefined;
    const files = typeof path === "string" ? globSync(path, { cwd: root }).map(normalizePath).sort() : [];
    if (max === undefined || files.length === 0) {
      lines.push(
        `each-file size: ${label}: ${files.length === 0 ? "matches no file" : "has no readable limit"}; failing`,
      );
      ok = false;
      continue;
    }
    let largest = { file: "", size: 0 };
    for (const file of files) {
      const bytes = readFileSync(join(root, file));
      const brotli = Math.max(
        brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length,
        brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: BROTLI_QUALITY } }).length,
      );
      const size = Math.max(
        gzipSync(bytes, { level: 9 }).length,
        gzipSync(bytes, { level: GZIP_LEVEL }).length,
        brotli + BROTLI_EDGE_MARGIN_BYTES,
      );
      if (size > max) {
        ok = false;
        lines.push(`each-file size: ${label}: ${file}: ${size} B, limit ${max} B: FAIL`);
      }
      if (size > largest.size) largest = { file, size };
    }
    lines.push(
      `each-file size: ${label}: ${files.length} file(s), largest ${largest.file} ${largest.size} B, limit ${max} B`,
    );
  }
  return { ok, lines };
}

/** The scripts of a combined list in numbered pages, which exist only once such a list passes 20 bags. */
const COMBINED_SCRIPTS = {
  controls: "apps/web/dist/client/assets/listing-controls-*.js",
  island: "apps/web/dist/client/assets/large-combined-*.js",
};
/** As the large list's pair in `package.json`: with the inline boot snippet it stays under the 15 KB listing budget. */
export const COMBINED_SCRIPTS_LIMIT_BYTES = 14_000;

/**
 * Holds the two scripts of a numbered combined list to one limit, at the largest of gzip 8 and 9 and Brotli 4 and 11.
 * It has no `size-limit` row, since a row whose pattern matches no file fails and most builds have no such list.
 */
export function evaluateCombinedScripts(root: string): EdgeResult {
  const label = "combined list scripts";
  const island = globSync(COMBINED_SCRIPTS.island, { cwd: root });
  if (island.length === 0) return { ok: true, lines: [`${label}: no combined list has numbered pages`] };
  const controls = globSync(COMBINED_SCRIPTS.controls, { cwd: root });
  if (controls.length === 0) return { ok: false, lines: [`${label}: listing-controls matches no file; failing`] };
  const files = [...controls, ...island].map((file) => readFileSync(join(root, file)));
  const total = (size: (bytes: Buffer) => number) => files.reduce((sum, bytes) => sum + size(bytes), 0);
  const gzip = (level: number) => total((bytes) => gzipSync(bytes, { level }).length);
  const brotli = (quality: number) =>
    total((bytes) => brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: quality } }).length);
  const largest = Math.max(
    gzip(9),
    gzip(GZIP_LEVEL),
    Math.max(brotli(11), brotli(BROTLI_QUALITY)) + files.length * BROTLI_EDGE_MARGIN_BYTES,
  );
  const ok = largest <= COMBINED_SCRIPTS_LIMIT_BYTES;
  return {
    ok,
    lines: [`${label}: ${largest} B, limit ${COMBINED_SCRIPTS_LIMIT_BYTES} B: ${ok ? "pass" : "FAIL"}`],
  };
}

/**
 * Ensures every built stylesheet in `apps/web/dist/client.sheets` and every stylesheet or script anywhere under
 * `apps/web/dist/client` is covered in both gzip and Brotli by root `package.json` `size-limit` or
 * `size-limit-each-file` rows, so a new sheet or script cannot slip past `bun run size` unmeasured. A combined list's
 * script is covered by `evaluateCombinedScripts`.
 */
export function evaluateAssetCoverage(root: string): EdgeResult {
  const pkg: unknown = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const rawLimit =
    typeof pkg === "object" && pkg !== null ? (pkg as { "size-limit"?: unknown })["size-limit"] : undefined;
  const rawEach =
    typeof pkg === "object" && pkg !== null
      ? (pkg as { "size-limit-each-file"?: unknown })["size-limit-each-file"]
      : undefined;
  const gzipCovered = new Set<string>();
  const brotliCovered = new Set<string>();
  for (const file of globSync(COMBINED_SCRIPTS.island, { cwd: root }).map(normalizePath)) {
    gzipCovered.add(file);
    brotliCovered.add(file);
  }
  if (Array.isArray(rawLimit)) {
    for (const target of rawLimit) {
      const { path, limit, gzip, brotli } = (typeof target === "object" && target !== null ? target : {}) as {
        path?: unknown;
        limit?: unknown;
        gzip?: unknown;
        brotli?: unknown;
      };
      if (typeof limit !== "string" || parseLimit(limit) === undefined) continue;
      if (gzip === false && brotli === false) continue;
      const globs = (Array.isArray(path) ? path : [path]).filter((p): p is string => typeof p === "string");
      for (const glob of globs) {
        for (const file of globSync(glob, { cwd: root }).map(normalizePath)) {
          if (gzip === true) gzipCovered.add(file);
          if (brotli === true) brotliCovered.add(file);
        }
      }
    }
  }
  if (Array.isArray(rawEach)) {
    for (const row of rawEach) {
      const { path, limit } = (typeof row === "object" && row !== null ? row : {}) as {
        path?: unknown;
        limit?: unknown;
      };
      if (typeof path !== "string" || typeof limit !== "string" || parseLimit(limit) === undefined) continue;
      for (const file of globSync(path, { cwd: root }).map(normalizePath)) {
        gzipCovered.add(file);
        brotliCovered.add(file);
      }
    }
  }
  const built = [
    ...listFiles(root, BUILT_SHEETS_DIR, (name) => name.endsWith(".css")),
    ...listFiles(root, BUILT_CLIENT_DIR, (name) => /\.(?:css|m?js)$/.test(name)),
  ];
  const lines: string[] = [];
  let ok = true;
  for (const file of built) {
    const missing = [...(!gzipCovered.has(file) ? ["gzip"] : []), ...(!brotliCovered.has(file) ? ["Brotli"] : [])];
    if (missing.length > 0) {
      ok = false;
      lines.push(`asset coverage: ${file}: not covered by size-limit (${missing.join(" and ")}): FAIL`);
    }
  }
  if (ok) lines.push(`asset coverage: ${built.length} built stylesheet(s) and script(s) covered by size checks: pass`);
  return { ok, lines };
}

/** Parses a size-limit limit the way size-limit does: kB is 1,000 bytes, KiB 1,024. */
export function parseLimit(limit: string): number | undefined {
  const match = /^(\d+(?:\.\d+)?)\s*(?:([kmg])?(i)?b)?$/i.exec(limit.trim());
  if (!match) return undefined;
  const [, number, prefix, iec] = match;
  const power = prefix ? "kmg".indexOf(prefix.toLowerCase()) + 1 : 0;
  return Math.floor(Number.parseFloat(number ?? "0") * (iec ? 1024 : 1000) ** power);
}
