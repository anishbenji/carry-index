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

/**
 * Maximum UTF-8 byte length of a serialized base build snapshot passed via `$GITHUB_OUTPUT` / `env:`. Kept safely
 * below Linux's 128 KiB single-environment-variable limit (`MAX_ARG_STRLEN`) and GitHub's 1 MiB step-output limit.
 */
export const MAX_BASE_SITE_BYTES = 100_000;

/** Snapshot of a sealed build: its serving config, `_headers`, `_redirects`, and every served file's SHA-256. */
export interface SiteSnapshot {
  config: string;
  headers: string | null;
  redirects: string | null;
  /** Served files only (`_headers` and `_redirects` are control files, never served as assets). */
  files: ReadonlyMap<string, string>;
}

export type SiteSnapshotResult = { ok: true; snapshot: SiteSnapshot } | { ok: false; problems: readonly Problem[] };
export type ParseSiteSnapshotResult = { ok: true; snapshot: SiteSnapshot } | { ok: false; reason: string };

const CONTROL_FILES = new Set(["_headers", "_redirects"]);
const HEX_SHA256 = /^[0-9a-f]{64}$/;
const SNAPSHOT_KEYS = ["config", "files", "headers", "redirects", "v"];

function isValidServedPath(path: string): boolean {
  if (path === "" || path.startsWith("/") || path.endsWith("/") || CONTROL_FILES.has(path)) return false;
  return !path.split("/").some((s) => s === "" || s === "." || s === ".." || s.includes("\\") || s.includes("\0"));
}

/**
 * Seals `siteDir` with `worker` (`PUBLIC_SITE` by default) and records the emitted `wrangler.json`, `_headers`,
 * `_redirects` and each served file's SHA-256, removing the temporary sealed folder before returning.
 */
export async function siteSnapshot(
  siteDir: string,
  worker: AssetsOnlyWorker = PUBLIC_SITE,
): Promise<SiteSnapshotResult> {
  const sealed = await seal(siteDir, worker);
  if (!sealed.ok) return { ok: false, problems: sealed.problems };
  try {
    const config = readFileSync(sealed.bundle.configPath, "utf8");
    const headersPath = join(sealed.bundle.siteDir, "_headers");
    const redirectsPath = join(sealed.bundle.siteDir, "_redirects");
    const headers = existsSync(headersPath) ? readFileSync(headersPath, "utf8") : null;
    const redirects = existsSync(redirectsPath) ? readFileSync(redirectsPath, "utf8") : null;
    const entries = sealed.bundle.manifest
      .filter((entry) => !CONTROL_FILES.has(entry.path))
      .sort((a, b) => byCodeUnit(a.path, b.path))
      .map((entry): [string, string] => [entry.path, entry.sha256]);
    return { ok: true, snapshot: { config, headers, redirects, files: new Map(entries) } };
  } finally {
    rmSync(sealed.bundle.dir, { recursive: true, force: true });
  }
}

/** Serializes `snapshot` as one single-line v2 JSON string (files as sorted `[path, sha256]` pairs). */
export function serializeSiteSnapshot(snapshot: SiteSnapshot): string {
  const files = [...snapshot.files.entries()].sort((a, b) => byCodeUnit(a[0], b[0]));
  return JSON.stringify({
    v: 2,
    config: snapshot.config,
    headers: snapshot.headers,
    redirects: snapshot.redirects,
    files,
  });
}

/**
 * Parses and validates a serialized base build snapshot. Rejects empty, oversized, multiline, legacy 64-hex,
 * malformed, version-mismatched or duplicate-entry inputs with a plain-English reason so the caller fails closed.
 */
export function parseSiteSnapshot(raw: string): ParseSiteSnapshotResult {
  if (Buffer.byteLength(raw, "utf8") > MAX_BASE_SITE_BYTES) {
    return { ok: false, reason: `base build list exceeds size limit (${MAX_BASE_SITE_BYTES} bytes)` };
  }
  const trimmed = raw.replace(/\r?\n$/, "");
  if (trimmed.trim() === "") return { ok: false, reason: "base build list is empty" };
  if (trimmed.includes("\n") || trimmed.includes("\r")) {
    return { ok: false, reason: "base build list is malformed (multiple lines)" };
  }
  if (HEX_SHA256.test(trimmed)) {
    return {
      ok: false,
      reason:
        "base commit uses the old whole-site fingerprint format; per-page warnings start once base has the new producer",
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ok: false, reason: "base build list is not valid JSON" };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { ok: false, reason: "base build list is not a JSON object" };
  }
  const obj = parsed as Record<string, unknown>;
  const keys = Object.keys(obj).sort(byCodeUnit);
  if (keys.length !== SNAPSHOT_KEYS.length || keys.some((k, i) => k !== SNAPSHOT_KEYS[i])) {
    return { ok: false, reason: "base build list has missing or unexpected fields" };
  }
  if (obj.v !== 2) return { ok: false, reason: "unsupported base build list format version" };
  if (typeof obj.config !== "string" || obj.config === "") {
    return { ok: false, reason: "base build list has missing or empty serving config" };
  }
  if (obj.headers !== null && typeof obj.headers !== "string") {
    return { ok: false, reason: "base build list has malformed _headers field" };
  }
  if (obj.redirects !== null && typeof obj.redirects !== "string") {
    return { ok: false, reason: "base build list has malformed _redirects field" };
  }
  if (!Array.isArray(obj.files) || obj.files.length === 0 || obj.files.length > MAX_SITE_FILES) {
    return { ok: false, reason: "base build list has missing, empty or oversized files list" };
  }
  const files = new Map<string, string>();
  for (const item of obj.files) {
    if (!Array.isArray(item) || item.length !== 2 || typeof item[0] !== "string" || typeof item[1] !== "string") {
      return { ok: false, reason: "base build list has a malformed file entry" };
    }
    const [path, sha256] = item;
    if (!isValidServedPath(path)) return { ok: false, reason: "base build list has an invalid file path" };
    if (!HEX_SHA256.test(sha256)) return { ok: false, reason: "base build list has an invalid file hash" };
    if (files.has(path)) return { ok: false, reason: "base build list lists a file more than once" };
    files.set(path, sha256);
  }
  return { ok: true, snapshot: { config: obj.config, headers: obj.headers, redirects: obj.redirects, files } };
}

const CSP_LINE = /^([ \t]*content-security-policy[ \t]*:)(.*)$/i;
const CSP_SHA256 = /^'sha256-[A-Za-z0-9+/_-]+={0,2}'$/;
const HASH_DIRECTIVES = new Set(["script-src", "style-src"]);

/**
 * `_headers` text with `'sha256-…'` sources stripped from `script-src` and `style-src` directives on
 * `Content-Security-Policy` lines (replaced by a single NUL marker when at least one hash was present, so dropping
 * all hashes still differs). Every other line, directive, removal (`! Name`), path rule and non-ASCII space stays
 * verbatim; a CSP value containing a comma (a policy list) is left untouched.
 */
export function normalizeHeaders(text: string): string {
  return text
    .split("\n")
    .map((line) => {
      const match = CSP_LINE.exec(line);
      if (!match) return line;
      const prefix = match[1] as string;
      const value = match[2] as string;
      if (value.includes(",")) return line;
      const normalized = value
        .split(";")
        .map((part) => {
          const lead = /^[ \t]*/.exec(part)?.[0] ?? "";
          const trail = /[ \t]*$/.exec(part)?.[0] ?? "";
          const body = part.slice(lead.length, part.length - trail.length);
          // Split on ASCII space/tab only so a Unicode space stays visible as a difference.
          const tokens = body === "" ? [] : body.split(/[ \t]+/);
          const name = tokens[0]?.toLowerCase() ?? "";
          if (!HASH_DIRECTIVES.has(name)) return part;
          const kept = [tokens[0] as string];
          let hadHash = false;
          for (const token of tokens.slice(1)) {
            if (CSP_SHA256.test(token)) hadHash = true;
            else kept.push(token);
          }
          if (hadHash) kept.push("\0");
          return `${lead}${kept.join(" ")}${trail}`;
        })
        .join(";");
      return `${prefix}${normalized}`;
    })
    .join("\n");
}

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
