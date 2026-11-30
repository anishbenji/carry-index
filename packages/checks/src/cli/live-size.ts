import { readFileSync } from "node:fs";
import { join } from "node:path";
import { evaluateLiveSizes, rawFetch } from "../live-size.ts";
import { REPO_ROOT } from "./root.ts";

/**
 * The live size check, run by deploy-public.yml's deploy job after the gate has promoted and confirmed a build:
 * read-only GETs of every page on the public site (docs/deploy.md). No token, no write. Each request has 5 s to finish,
 * so the whole check stays inside the step's 4-minute limit even if every request times out.
 */
const ORIGIN = "https://carryjournal.com";
const REQUEST_TIMEOUT_MS = 5000;

const pkg: unknown = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8"));
const result = await evaluateLiveSizes(pkg, ORIGIN, rawFetch(REQUEST_TIMEOUT_MS));
for (const line of result.lines) console.log(line);
if (!result.ok) {
  console.log(
    `live size: FAIL: a page on ${ORIGIN} is over its size budget, uncompressed, or did not load (lines marked FAIL above)`,
  );
}
process.exit(result.ok ? 0 : 1);
