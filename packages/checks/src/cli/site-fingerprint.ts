import { join } from "node:path";
import { MAX_BASE_SITE_BYTES, serializeSiteSnapshot, siteSnapshot } from "../site-fingerprint.ts";
import { REPO_ROOT } from "./root.ts";

/**
 * Prints the single-line v2 JSON build snapshot of the sealed built site and `PUBLIC_SITE` serving config from this
 * checkout: `node packages/checks/src/cli/site-fingerprint.ts [siteDir]`.
 *
 * Refuses flags or extra arguments with exit 2. On a seal failure, prints only the problem rules, and on any other
 * error only its code (never file paths, which may be private in public CI logs), and exits 1.
 */
const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && (args[0] === "" || args[0]?.startsWith("-")))) {
  console.error("usage: site-fingerprint.ts [siteDir]");
  process.exit(2);
}

const siteDir = args[0] ?? join(REPO_ROOT, "apps", "web", "dist", "client");
try {
  const result = await siteSnapshot(siteDir);
  if (!result.ok) {
    const rules = [...new Set(result.problems.map((problem) => problem.rule))].join(", ");
    console.error(`site-fingerprint: seal failed (${result.problems.length} problem(s): ${rules})`);
    process.exit(1);
  }
  const json = serializeSiteSnapshot(result.snapshot);
  const bytes = Buffer.byteLength(json, "utf8");
  if (bytes > MAX_BASE_SITE_BYTES) {
    console.error(`site-fingerprint: snapshot exceeds size limit (${bytes} > ${MAX_BASE_SITE_BYTES} bytes)`);
    process.exit(1);
  }
  process.stdout.write(`${json}\n`);
} catch (error) {
  // Only the error's code or class: a filesystem error's message quotes the path.
  const code = error instanceof Error ? ((error as NodeJS.ErrnoException).code ?? error.name) : "error";
  console.error(`site-fingerprint: stopped on an unexpected ${code}`);
  process.exit(1);
}
