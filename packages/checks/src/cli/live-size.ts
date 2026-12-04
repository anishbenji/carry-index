import { join, resolve } from "node:path";
import { evaluateLiveSizes, LIVE_REQUEST_TIMEOUT_MS, rawFetch, routeBudgetRows } from "../live-size.ts";
import { loadRouteBudgets } from "../route-budgets.ts";
import { REPO_ROOT } from "./root.ts";

/**
 * The live size check, run by deploy-public.yml's deploy job after the gate has promoted and confirmed a build:
 * read-only GETs of every page on the public site (docs/deploy.md). No token, no write. Each page's budget is its route
 * type's in packages/deploy/route-budgets.json; a budget file that does not parse fails before anything is fetched. Its
 * one argument is the built site folder the gate deployed (default: apps/web/dist/client); a live page is measured only once its body is that
 * folder's file, asked again for up to LIVE_FRESH_WINDOW_MS. LIVE_CONCURRENCY requests run at once, each with
 * LIVE_REQUEST_TIMEOUT_MS to finish, so the whole check stays inside the step's limit even if every reply is stale
 * and slow (a test holds this), and lines print in row order as they become known.
 */
const ORIGIN = "https://carryjournal.com";

const siteDir = resolve(process.argv[2] ?? join(REPO_ROOT, "apps/web/dist/client"));
const loaded = loadRouteBudgets(REPO_ROOT);
const rows = loaded.ok ? routeBudgetRows(loaded.budgets, siteDir) : { pkg: {}, problems: loaded.problems };
for (const problem of rows.problems) console.log(problem);
const result =
  rows.problems.length > 0
    ? { ok: false }
    : await evaluateLiveSizes(rows.pkg, siteDir, ORIGIN, rawFetch(LIVE_REQUEST_TIMEOUT_MS), (line) =>
        console.log(line),
      );
if (!result.ok) {
  console.log(
    `live size: FAIL: a page on ${ORIGIN} is over its size budget, uncompressed, not the deployed build, did not load, or has no size row (lines above)`,
  );
}
// Set the code and let Node exit on its own, so every verdict line reaches a backed-up pipe first.
process.exitCode = result.ok ? 0 : 1;
