import { join } from "node:path";
import { siteFingerprint } from "../site-fingerprint.ts";
import { REPO_ROOT } from "./root.ts";

/**
 * Prints the 64-character lowercase hex SHA-256 fingerprint of the sealed built site and `PUBLIC_SITE` serving config
 * from this checkout: `node packages/checks/src/cli/site-fingerprint.ts [siteDir]`.
 *
 * Refuses flags or extra arguments with exit 2. On a seal failure, prints only the problem rules (never file paths,
 * which may be private in public CI logs) and exits 1.
 */
const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && (args[0] === "" || args[0]?.startsWith("-")))) {
  console.error("usage: site-fingerprint.ts [siteDir]");
  process.exit(2);
}

const siteDir = args[0] ?? join(REPO_ROOT, "apps", "web", "dist", "client");
try {
  const result = await siteFingerprint(siteDir);
  if (!result.ok) {
    const rules = [...new Set(result.problems.map((problem) => problem.rule))].join(", ");
    console.error(`site-fingerprint: seal failed (${result.problems.length} problem(s): ${rules})`);
    process.exit(1);
  }
  process.stdout.write(`${result.fingerprint}\n`);
} catch (error) {
  console.error(`site-fingerprint: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
