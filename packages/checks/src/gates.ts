import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROUTE_BUDGETS_FILE } from "../../deploy/src/route-budgets.ts";
import { listFiles } from "./files.ts";
import { loadRouteBudgets, matchRouteTypes, SITE_DIR } from "./route-budgets.ts";

/** Where `apps/web` writes its build. Pages are the HTML files under it. */
export const WEB_DIST = "apps/web/dist";

export type GateResult =
  | { kind: "pass"; lines: string[] }
  | { kind: "fail"; lines: string[] }
  | { kind: "run"; lines: string[]; command: string[] };

/** Lists the built HTML pages under apps/web/dist, sorted, as repo-relative paths. */
export function findBuiltPages(root: string): string[] {
  return listFiles(root, WEB_DIST, (name) => name.endsWith(".html"));
}

/**
 * `bun run size`: runs size-limit whenever the root package.json has `size-limit` targets. Without targets it
 * passes with a "no pages yet" line only while apps/web/dist holds neither HTML nor JavaScript, and fails once
 * it holds either, so built code is never left unmeasured. Once pages exist, every built page must sit in the built
 * site and match exactly one route type in `packages/deploy/route-budgets.json` (ADR-0017 amendment of 4 Dec 2026),
 * which `evaluateRouteBudgets` then judges it against.
 */
export function evaluateSizeGate(root: string): GateResult {
  const targets = readRootPackage(root)["size-limit"];
  const hasTargets = Array.isArray(targets) && targets.length > 0;
  const output = listFiles(root, WEB_DIST, (name) => /\.(html|m?js)$/.test(name));
  if (!hasTargets) {
    if (output.length === 0) {
      return {
        kind: "pass",
        lines: ["size: no pages yet (apps/web/dist has no HTML or JavaScript); nothing to measure"],
      };
    }
    return {
      kind: "fail",
      lines: [
        `size: apps/web emits ${output.length} HTML or JavaScript file(s) but the root package.json has no "size-limit" targets.`,
        "Add the N2 budgets as size-limit entries before building.",
      ],
    };
  }
  const pages = output.filter((file) => file.endsWith(".html"));
  if (pages.length > 0) {
    const loaded = loadRouteBudgets(root);
    if (!loaded.ok) {
      return {
        kind: "fail",
        lines: [`size: ${pages.length} built HTML page(s), but the route budgets cannot be read:`, ...loaded.problems],
      };
    }
    const outside = pages.filter((page) => !page.startsWith(`${SITE_DIR}/`));
    const { problems } = matchRouteTypes(
      pages.filter((page) => page.startsWith(`${SITE_DIR}/`)).map((page) => page.slice(SITE_DIR.length + 1)),
      loaded.budgets,
    );
    if (outside.length > 0 || problems.length > 0) {
      return {
        kind: "fail",
        lines: [
          `size: ${outside.length + problems.length} of ${pages.length} built HTML page(s) have no single route type:`,
          ...outside.map((page) => `  ${page}: outside the built site ${SITE_DIR}`),
          ...problems.map((problem) => `  ${problem}`),
          `Every page needs an N2 HTML budget; add its route type to ${ROUTE_BUDGETS_FILE} (a recorded decision).`,
        ],
      };
    }
  }
  return {
    kind: "run",
    lines: [`size: ${targets.length} size-limit target(s)`],
    command: ["size-limit"],
  };
}

/** The most shards `test:e2e --shard=<i>/<n>` accepts; CI runs 3. */
export const E2E_MAX_SHARDS = 16;

/**
 * `bun run test:e2e`: passes with a "no pages yet" line while there is neither a page nor a Playwright config.
 * Once either exists it needs both: a config without pages means the build was skipped, so it fails rather than
 * skipping the end-to-end, axe, header and bfcache runs; pages without a config fail too. Then runs Playwright.
 *
 * `args` may be empty or one `--shard=<i>/<n>` (1 <= i <= n <= `E2E_MAX_SHARDS`), which CI's browser-tests legs pass to
 * run the suite as shards. Anything else fails before Playwright starts: no other argument can narrow or change the
 * tests the check runs, and no total can make Playwright allocate per shard (it sizes an array by the total).
 */
export function evaluateE2eGate(root: string, args: readonly string[] = []): GateResult {
  // The arguments are checked first, so a bad one fails in every state, the no-pages-yet scaffold included. At most
  // two digits each, so both are small safe integers before they are compared.
  const shard = args.length === 1 ? /^--shard=([1-9]\d?)\/([1-9]\d?)$/.exec(args[0] ?? "") : null;
  const index = Number(shard?.[1]);
  const total = Number(shard?.[2]);
  if (args.length > 0 && (shard === null || index > total || total > E2E_MAX_SHARDS)) {
    return {
      kind: "fail",
      lines: [`test:e2e: the only argument it takes is --shard=<i>/<n>, with 1 <= i <= n <= ${E2E_MAX_SHARDS}`],
    };
  }
  const pages = findBuiltPages(root);
  const configured = existsSync(join(root, "playwright.config.ts"));
  if (pages.length === 0 && configured) {
    return {
      kind: "fail",
      lines: ["test:e2e: playwright.config.ts exists but apps/web/dist has no pages; run `bun run build` first"],
    };
  }
  if (pages.length === 0)
    return { kind: "pass", lines: ["test:e2e: no pages yet (apps/web/dist has no HTML); nothing to test"] };
  if (!configured) {
    return {
      kind: "fail",
      lines: [
        `test:e2e: apps/web emits ${pages.length} page(s) but there is no playwright.config.ts at the repo root.`,
        "Add the Playwright config and end-to-end tests before building pages.",
      ],
    };
  }
  return {
    kind: "run",
    lines: [`test:e2e: ${pages.length} page(s); running Playwright${shard ? `, shard ${shard[1]}/${shard[2]}` : ""}`],
    command: ["playwright", "test", ...args],
  };
}

function readRootPackage(root: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : {};
}
