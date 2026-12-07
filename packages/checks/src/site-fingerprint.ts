import { createHash } from "node:crypto";
import { readFileSync, rmSync } from "node:fs";
import type { Problem } from "../../deploy/src/problems.ts";
import type { ManifestEntry } from "../../deploy/src/seal.ts";
import { seal } from "../../deploy/src/seal.ts";
import { byCodeUnit } from "../../deploy/src/walk.ts";
import type { AssetsOnlyWorker } from "../../deploy/src/workers.ts";
import { PUBLIC_SITE } from "../../deploy/src/workers.ts";

/**
 * Fingerprints a built site together with the serving config that `e2e/serve.ts` emits (`PUBLIC_SITE`), reusing the
 * deploy gate's own `seal` so every file in the site (with `_headers`, `_redirects`, `robots.txt` and canonical fit
 * data) and its `wrangler.json` config are validated and hashed from that checkout alone.
 */

/** The three cases in which the two runner-sensitive speed budgets warn instead of failing. */
export type WarnReason = "identical-to-base" | "main" | "live";

/** Plain-English reason printed beside each warning and in GitHub annotations. */
export const WARN_REASON_LABELS: Readonly<Record<WarnReason, string>> = {
  "identical-to-base": "built site and serving config are identical to base",
  main: "push to main",
  live: "live site after deploy",
};

/**
 * Deterministic SHA-256 digest of the emitted serving config and every sealed file's path, size and content hash.
 * Entries are sorted by code unit so caller order cannot change the digest.
 */
export function siteFingerprintFromManifest(config: string, manifest: readonly ManifestEntry[]): string {
  const sorted = [...manifest].sort((a, b) => byCodeUnit(a.path, b.path));
  const payload = JSON.stringify({
    config,
    files: sorted.map((entry) => [entry.path, entry.size, entry.sha256]),
  });
  return createHash("sha256").update(payload).digest("hex");
}

export type SiteFingerprintResult =
  | { ok: true; fingerprint: string; fileCount: number }
  | { ok: false; problems: readonly Problem[] };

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
    const config = readFileSync(sealed.bundle.configPath, "utf8");
    const fingerprint = siteFingerprintFromManifest(config, sealed.bundle.manifest);
    return { ok: true, fingerprint, fileCount: sealed.bundle.manifest.length };
  } finally {
    rmSync(sealed.bundle.dir, { recursive: true, force: true });
  }
}
