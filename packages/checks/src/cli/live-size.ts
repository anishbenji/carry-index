import { readFileSync } from "node:fs";
import { join } from "node:path";
import { evaluateLiveSizes, LIVE_REQUEST_TIMEOUT_MS, rawFetch } from "../live-size.ts";
import { REPO_ROOT } from "./root.ts";

/**
 * The live size check, run by deploy-public.yml's deploy job after the gate has promoted and confirmed a build:
 * read-only GETs of every page on the public site (docs/deploy.md). No token, no write. LIVE_CONCURRENCY requests
 * run at once, each with LIVE_REQUEST_TIMEOUT_MS to finish, so the whole check stays inside the step's limit even if
 * every request times out (a test holds this), and lines print in row order as they become known.
 */
const ORIGIN = "https://carryjournal.com";

const pkg: unknown = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8"));
const result = await evaluateLiveSizes(pkg, ORIGIN, rawFetch(LIVE_REQUEST_TIMEOUT_MS), (line) => console.log(line));
if (!result.ok) {
  console.log(
    `live size: FAIL: a page on ${ORIGIN} is over its size budget, uncompressed, or did not load (lines marked FAIL above)`,
  );
}
process.exit(result.ok ? 0 : 1);
