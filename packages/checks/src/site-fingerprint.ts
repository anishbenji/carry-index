import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { Problem } from "../../deploy/src/problems.ts";
import { bundleFingerprint, MAX_SITE_FILES, seal } from "../../deploy/src/seal.ts";
import { byCodeUnit } from "../../deploy/src/walk.ts";
import type { AssetsOnlyWorker } from "../../deploy/src/workers.ts";
import { PUBLIC_SITE } from "../../deploy/src/workers.ts";

export { siteFingerprintFromManifest } from "../../deploy/src/seal.ts";

/**
 * Fingerprints a built site together with the serving config that `e2e/serve.ts` emits (`PUBLIC_SITE`), reusing the
 * deploy gate's own `seal` so every file in the site (with `_headers`, `_redirects`, `robots.txt` and canonical fit
 * data) and its `wrangler.json` config are validated and hashed from that checkout alone.
 */

/** The three cases in which the two runner-sensitive speed budgets warn instead of failing. */
export type WarnReason = "identical-to-base" | "main" | "live";

/** Plain-English reason printed beside each warning and in GitHub annotations. */
export const WARN_REASON_LABELS: Readonly<Record<WarnReason, string>> = {
  "identical-to-base": "page and everything it loaded are identical to base",
  main: "push to main",
  live: "live site after deploy",
};

export type SiteFingerprintResult =
  | { ok: true; fingerprint: string; fileCount: number }
  | { ok: false; problems: readonly Problem[] };

/** Max UTF-8 bytes for a serialized base build snapshot (below Linux's 128 KiB `MAX_ARG_STRLEN`). */
export const MAX_BASE_SITE_BYTES = 100_000;

/** Snapshot of a sealed build: serving config, `_headers`, `_redirects`, and every served file's SHA-256. */
export interface SiteSnapshot {
  config: string;
  headers: string | null;
  redirects: string | null;
  files: ReadonlyMap<string, string>;
}

const CONTROL = new Set(["_headers", "_redirects"]);
const HEX_SHA256 = /^[0-9a-f]{64}$/;
const KEYS = "config,files,headers,redirects,v";
const CSP_SHA256 = /^'sha256-[A-Za-z0-9+/_-]+={0,2}'$/;
const HASH_DIRS = new Set(["script-src", "style-src"]);
const isStr = (v: unknown): v is string => typeof v === "string";
const isOptStr = (v: unknown): v is string | null => v === null || typeof v === "string";

export const isValidServedPath = (p: string): boolean =>
  p !== "" &&
  !p.startsWith("/") &&
  !p.endsWith("/") &&
  !CONTROL.has(p) &&
  !p.split("/").some((s) => s === "" || s === "." || s === ".." || s.includes("\\") || s.includes("\0"));

function check(ok: boolean, why: string): asserts ok {
  if (!ok) throw new Error(why);
}

/** Seals `siteDir` with `worker` and records `wrangler.json`, `_headers`, `_redirects` and each served file's SHA-256. */
export async function siteSnapshot(
  siteDir: string,
  worker: AssetsOnlyWorker = PUBLIC_SITE,
): Promise<{ ok: true; snapshot: SiteSnapshot } | { ok: false; problems: readonly Problem[] }> {
  const sealed = await seal(siteDir, worker);
  if (!sealed.ok) return { ok: false, problems: sealed.problems };
  try {
    const { configPath, siteDir: out, manifest } = sealed.bundle;
    const opt = (f: string): string | null => (existsSync(join(out, f)) ? readFileSync(join(out, f), "utf8") : null);
    const files = new Map(
      manifest.filter((e) => !CONTROL.has(e.path)).map((e): [string, string] => [e.path, e.sha256]),
    );
    return {
      ok: true,
      snapshot: {
        config: readFileSync(configPath, "utf8"),
        headers: opt("_headers"),
        redirects: opt("_redirects"),
        files,
      },
    };
  } finally {
    rmSync(sealed.bundle.dir, { recursive: true, force: true });
  }
}

/** Serializes `snapshot` as one single-line v2 JSON string (files as sorted `[path, sha256]` pairs). */
export const serializeSiteSnapshot = ({ config, headers, redirects, files }: SiteSnapshot): string =>
  JSON.stringify({
    v: 2,
    config,
    headers,
    redirects,
    files: [...files.entries()].sort((a, b) => byCodeUnit(a[0], b[0])),
  });

/** Parses and validates a serialized base build snapshot, failing closed with a plain-English reason. */
export function parseSiteSnapshot(raw: string): { ok: true; snapshot: SiteSnapshot } | { ok: false; reason: string } {
  try {
    check(Buffer.byteLength(raw, "utf8") <= MAX_BASE_SITE_BYTES, `exceeds size limit (${MAX_BASE_SITE_BYTES} bytes)`);
    const text = raw.replace(/\r?\n$/, "");
    check(text.trim() !== "", "is empty");
    check(!/[\r\n]/.test(text), "is malformed (multiple lines)");
    if (HEX_SHA256.test(text)) {
      return {
        ok: false,
        reason:
          "base commit uses the old whole-site fingerprint format; per-page warnings start once base has the new producer",
      };
    }
    const parsed: unknown = JSON.parse(text);
    check(typeof parsed === "object" && parsed !== null && !Array.isArray(parsed), "is not a JSON object");
    const o = parsed as Record<string, unknown>;
    check(Object.keys(o).sort(byCodeUnit).join(",") === KEYS, "has missing or unexpected fields");
    check(o.v === 2, "has an unsupported format version");
    check(isStr(o.config) && o.config !== "", "has an empty serving config");
    check(isOptStr(o.headers) && isOptStr(o.redirects), "has malformed _headers or _redirects");
    check(Array.isArray(o.files) && o.files.length > 0 && o.files.length <= MAX_SITE_FILES, "has invalid files");
    const files = new Map<string, string>();
    for (const r of o.files) {
      check(Array.isArray(r) && r.length === 2 && isStr(r[0]) && isStr(r[1]), "has a malformed file entry");
      check(isValidServedPath(r[0]), "has an invalid file path");
      check(HEX_SHA256.test(r[1]), "has an invalid file hash");
      check(!files.has(r[0]), "lists a file more than once");
      files.set(r[0], r[1]);
    }
    return { ok: true, snapshot: { config: o.config, headers: o.headers, redirects: o.redirects, files } };
  } catch (error) {
    return {
      ok: false,
      reason: `base build list ${error instanceof SyntaxError ? "is not valid JSON" : (error as Error).message}`,
    };
  }
}

/** `_headers` with `'sha256-…'` sources stripped from `script-src`/`style-src` on CSP lines (NUL marker if any present). */
export const normalizeHeaders = (text: string): string =>
  text.replace(
    /^([ \t]*content-security-policy[ \t]*:)([^\n,]*)$/gim,
    (_, prefix: string, value: string) =>
      `${prefix}${value
        .split(";")
        .map((part) => {
          const [, l = "", inner = "", r = ""] = /^([ \t]*)([\s\S]*?)([ \t]*)$/.exec(part) ?? [];
          const toks = inner ? inner.split(/[ \t]+/) : [];
          if (!HASH_DIRS.has(toks[0]?.toLowerCase() ?? "")) return part;
          const kept = toks.filter((t, i) => i === 0 || !CSP_SHA256.test(t));
          return `${l}${(kept.length < toks.length ? [...kept, "\0"] : kept).join(" ")}${r}`;
        })
        .join(";")}`,
  );

/**
 * Seals `siteDir` with `worker` (`PUBLIC_SITE` by default), hashes the emitted `wrangler.json` and sealed manifest,
 * and removes the temporary sealed bundle before returning.
 */
export async function siteFingerprint(
  siteDir: string,
  worker: AssetsOnlyWorker = PUBLIC_SITE,
): Promise<SiteFingerprintResult> {
  const sealed = await seal(siteDir, worker);
  if (!sealed.ok) return { ok: false, problems: sealed.problems };
  try {
    return { ok: true, fingerprint: bundleFingerprint(sealed.bundle), fileCount: sealed.bundle.manifest.length };
  } finally {
    rmSync(sealed.bundle.dir, { recursive: true, force: true });
  }
}
