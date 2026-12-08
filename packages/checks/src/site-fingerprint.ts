import { rmSync } from "node:fs";
import type { Problem } from "../../deploy/src/problems.ts";
import { bundleFingerprint, seal } from "../../deploy/src/seal.ts";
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
  "identical-to-base": "built site and serving config are identical to base",
  main: "push to main",
  live: "live site after deploy",
};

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
    return { ok: true, fingerprint: bundleFingerprint(sealed.bundle), fileCount: sealed.bundle.manifest.length };
  } finally {
    rmSync(sealed.bundle.dir, { recursive: true, force: true });
  }
}
