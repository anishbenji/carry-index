import { createHmac, randomBytes } from "node:crypto";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as catalogue from "@cj/schema";
import { scanBundle } from "./canary.ts";
import type { Fetch } from "./check3.ts";
import {
  activeDeployment,
  checkDryRun,
  checkLive,
  checkSubdomain,
  checkVersion,
  soleVersion,
  uploadedVersion,
  versionTag,
} from "./check3.ts";
import { copyCheckProblems } from "./copy-voice.ts";
import { checkModuleGraph } from "./graph-check.ts";
import { checkHeaders } from "./headers.ts";
import { previewNoindex } from "./preview-smoke.ts";
import type { CheckResult, Problem, Rule } from "./problems.ts";
import { redirectProblems } from "./redirects.ts";
import type { RunOptions, Spawn, SpawnResult } from "./runner.ts";
import { runWrangler } from "./runner.ts";
import type { SealedBundle } from "./seal.ts";
import { bundleFingerprint, bundleIntact, deployTag, seal } from "./seal.ts";
import {
  neverPublicFields,
  openShapes,
  publicSurface,
  rewriteProblems,
  schemaConversionProblems,
  strictnessProblems,
  unknownExports,
} from "./surface.ts";
import { volumeUnitProblems } from "./volume-units.ts";
import type { AssetsOnlyWorker } from "./workers.ts";
import { PREVIEW_SITE, PUBLIC_SITE } from "./workers.ts";

export type GateCommand = "check" | "compare" | "deploy" | "preview" | "triggers";

export type CliArgs = { ok: true; command: GateCommand; siteDir: string } | { ok: false; reason: string };

/**
 * Accepts exactly `check`, `compare`, `deploy`, `preview` or `triggers` and a site folder. Every other argument, flag or extra
 * positional is refused: nothing reaches Wrangler's command line from outside the gate.
 */
export function parseCliArgs(argv: readonly string[]): CliArgs {
  if (argv.length !== 2) return { ok: false, reason: "expected exactly a command and a site folder" };
  const [command, siteDir] = argv;
  if (
    command !== "check" &&
    command !== "compare" &&
    command !== "deploy" &&
    command !== "preview" &&
    command !== "triggers"
  ) {
    return { ok: false, reason: "the command must be check, compare, deploy, preview or triggers" };
  }
  if (siteDir === undefined || siteDir === "" || siteDir.startsWith("-")) {
    return { ok: false, reason: "the site folder must be a path, not a flag" };
  }
  return { ok: true, command, siteDir };
}

const USAGE = "usage: check <siteDir> | compare <siteDir> | deploy <siteDir> | preview <siteDir> | triggers <siteDir>";

const SNAPSHOT = fileURLToPath(new URL("../public-surface.json", import.meta.url));

/**
 * Check 1's schema half on the catalogue schemas the build reads: the readable surface must equal the committed
 * `public-surface.json` (each line added or removed is a `surface-changed` problem at its path), with no
 * never-public name, no open shape and no schema that rewrites its output after parsing. The import ban is the other half; it runs with the tests (T8).
 */
export function checkCatalogue(): Problem[] {
  const expected = new Set(JSON.parse(readFileSync(SNAPSHOT, "utf8")) as string[]);
  const actual = new Set(publicSurface(catalogue));
  const changed = [...expected, ...actual]
    .filter((line) => expected.has(line) !== actual.has(line))
    .map((line): Problem => ({ path: line.slice(0, line.lastIndexOf(": ")), rule: "surface-changed" }));
  return [
    ...unknownExports(catalogue),
    ...schemaConversionProblems(catalogue),
    ...changed,
    ...neverPublicFields(catalogue),
    ...openShapes(catalogue),
    ...strictnessProblems(catalogue),
    ...rewriteProblems(catalogue),
  ];
}

/**
 * After a failed Wrangler run, the Cloudflare error codes in its output (`[code: 10000]`), one line each. Nothing
 * else of the output is printed: its messages can hold paths, account details or file contents.
 */
const AUTH_WORDING = /Authentication error|not authenticated|Invalid (?:API|access) token|wrangler login/i;

function logWranglerCodes(io: CliIo, result: SpawnResult): void {
  if (result.exitCode === 0) return;
  const output = `${result.stdout}\n${result.stderr}`;
  const codes = new Set([...output.matchAll(/\[code: (\d{1,6})\]/g)].map((m) => m[1]));
  for (const code of codes) io.log(`wrangler-error: code ${code}`);
  // Matched, never printed: Cloudflare's authentication codes and Wrangler's own wording (cli.js:206430).
  if (codes.has("10000") || codes.has("9109") || AUTH_WORDING.test(output)) io.log("wrangler-auth-error");
}

/** One problem per line. The path is JSON-quoted, so a file name cannot add lines or terminal escapes to the log. */
function logProblems(io: CliIo, problems: readonly Problem[]): void {
  for (const problem of problems) {
    const status = problem.status === undefined ? "" : `${problem.status} `;
    io.log(`${problem.rule}: ${status}${JSON.stringify(problem.path)}`);
  }
}

/** Names the gate itself owns and checks: printed as they are, since they cannot carry anything private. */
const FIXED_NAMES: ReadonlySet<string> = new Set([".", "_headers", "_redirects"]);

/**
 * File problems (seal, bundle scan, build graph) without their names (security-sol r2, S2-10): a rejected file's name
 * can itself be private (a recipient's email, an order reference), and CI logs are public. Each public line is
 * `<rule>: #<n> <ref>`, where `<ref>` is the first 8 hex of HMAC-SHA-256 of the path under a random 32-byte key made
 * fresh for each run: an unkeyed hash of a guessable name could be confirmed by hashing guesses. The key is written
 * only to the diagnostics file and never printed. The full paths go only to `diagnostics.txt` in a fresh
 * owner-only folder inside the run temp folder (`io.tempDir`, else `RUNNER_TEMP`, else the system temp folder),
 * which is never inside the site, the sealed (uploaded) folder or the checkout, and which the gate leaves for the
 * operator. The fixed names in `FIXED_NAMES` are printed as they are.
 */
function logFileProblems(io: CliIo, problems: readonly Problem[]): void {
  const key = randomBytes(32);
  const diagnostics: string[] = [];
  for (const problem of problems) {
    if (FIXED_NAMES.has(problem.path)) {
      logProblems(io, [problem]);
      continue;
    }
    const ref = createHmac("sha256", key).update(problem.path).digest("hex").slice(0, 8);
    const index = diagnostics.length + 1;
    io.log(`${problem.rule}: #${index} ${ref}`);
    diagnostics.push(`#${index} ${ref} ${problem.rule} ${JSON.stringify(problem.path)}`);
  }
  if (diagnostics.length === 0) return;
  // An empty or blank setting counts as unset: resolve("") is the working folder, the checkout (Neon N6).
  const root = resolve(io.tempDir?.trim() || io.env.RUNNER_TEMP?.trim() || tmpdir());
  const dir = mkdtempSync(join(root, "cj-gate-diagnostics-"));
  const file = join(dir, "diagnostics.txt");
  writeFileSync(file, `key ${key.toString("hex")}\n${diagnostics.join("\n")}\n`, { flag: "wx", mode: 0o600 });
  io.log(`gate: full paths for the #references above are in ${file} (private: never upload it)`);
}

export interface CliIo {
  /** The gate's only output channel. Lines name paths and rules, never file contents or secrets. */
  log: (line: string) => void;
  env: Readonly<Record<string, string | undefined>>;
  spawn: Spawn;
  fetch: Fetch;
  wrangler: string;
  /** The exact version of that Wrangler (`4.168.0`). */
  wranglerVersion: string;
  /** Waits between live-check retries; a real timer by default. */
  sleep?: (ms: number) => Promise<void>;
  /** The run temp folder, for the private diagnostics file; `RUNNER_TEMP` or the system temp folder by default. */
  tempDir?: string;
}

/** Live-check tries while the API only errors, and the wait before each retry. */
const LIVE_TRIES = 3;
const RETRY_WAIT_MS = 2_000;

/**
 * The public deploy gate. `check`: check 1 on the catalogue schemas, then seal, validate and scan the site folder
 * (check 2, with `copy-check` on its pages: process voice, AI idiom and claim tags, `volume-units`, and each redirect against the pages); nothing is spawned or fetched. `deploy`: the same, then the build-graph check (`graph-check.ts`), check
 * 3 before upload (the dry run), the
 * deploy, and the live check with rollback. `compare`: the checks of `deploy` up to the build graph, then whether the
 * live site already is this build (`compareWithLive`). Returns the exit code; never throws.
 */
export async function main(argv: readonly string[], io: CliIo): Promise<number> {
  try {
    return await run(argv, io);
  } catch (error) {
    // Only the error's class: a message can quote input (a file's contents, a reply body).
    io.log(`gate: stopped on an unexpected ${error instanceof Error ? error.name : "error"}`);
    // A failed compare step would stop the job before the deploy step, and an error here is a doubt, not a verdict:
    // the deploy step runs every check again itself.
    return argv[0] === "compare" ? 0 : 1;
  }
}

async function run(argv: readonly string[], io: CliIo): Promise<number> {
  const args = parseCliArgs(argv);
  if (!args.ok) {
    io.log(`gate: ${args.reason}; ${USAGE}`);
    return 2;
  }
  const accountId = io.env.CLOUDFLARE_ACCOUNT_ID;
  const apiToken = io.env.CLOUDFLARE_API_TOKEN;
  if (args.command !== "check" && (!apiToken || !accountId || !/^[0-9a-f]{32}$/.test(accountId))) {
    io.log(`gate: ${args.command} needs CLOUDFLARE_API_TOKEN and a 32-character hex CLOUDFLARE_ACCOUNT_ID`);
    return 1;
  }

  const schemaProblems = checkCatalogue();
  if (schemaProblems.length > 0) {
    logProblems(io, schemaProblems);
    io.log(`gate: check 1 failed with ${schemaProblems.length} problem(s); nothing was uploaded`);
    return 1;
  }

  const worker = args.command === "preview" ? PREVIEW_SITE : PUBLIC_SITE;
  const sealed = await seal(args.siteDir, worker);
  if (!sealed.ok) {
    logFileProblems(io, sealed.problems);
    io.log(`gate: seal failed with ${sealed.problems.length} problem(s); nothing was uploaded`);
    return 1;
  }
  const { bundle } = sealed;
  try {
    const redirects = join(bundle.siteDir, "_redirects");
    const scanned = [
      ...(await scanBundle(bundle.siteDir)),
      ...checkHeaders(bundle.siteDir, { requireFile: true }),
      ...copyCheckProblems(bundle.siteDir),
      ...volumeUnitProblems(bundle.siteDir),
      ...redirectProblems(
        existsSync(redirects) ? readFileSync(redirects, "utf8") : "",
        bundle.manifest.map((file) => file.path),
      ),
    ];
    if (scanned.length > 0) {
      logFileProblems(io, scanned);
      io.log(`gate: bundle scan failed with ${scanned.length} problem(s); nothing was uploaded`);
      return 1;
    }
    io.log(`gate: sealed and scanned ${bundle.manifest.length} file(s)`);
    if (args.command === "check" || !apiToken || !accountId) return 0;

    // The build-graph check: the bundled code must come from a build whose resolved modules were all public.
    const graph = checkModuleGraph(args.siteDir, bundle.manifest);
    if (graph.length > 0) {
      logFileProblems(io, graph);
      io.log(`gate: the build-graph check failed with ${graph.length} problem(s); nothing was uploaded`);
      return 1;
    }

    if (worker === PREVIEW_SITE && !previewNoindex(bundle.siteDir, io.env.PREVIEW_SUBDOMAIN)) {
      io.log("gate: preview requires exact noindex on all six pages; nothing was uploaded");
      return 1;
    }

    const api = { accountId, apiToken, fetch: io.fetch };
    const fingerprint = bundleFingerprint(bundle);
    const tag = deployTag(fingerprint, io.wranglerVersion);
    if (args.command === "compare") return await compareWithLive(io, tag, api);

    const options: RunOptions = { wrangler: io.wrangler, tag, spawn: io.spawn, env: io.env };
    const dryRun = await runWrangler(bundle, "dry-run", options);
    logWranglerCodes(io, dryRun);
    const before =
      dryRun.exitCode === 0
        ? checkDryRun(worker, `${dryRun.stdout}\n${dryRun.stderr}`)
        : { ok: false, problems: [{ path: worker.name, rule: "dry-run-output" } as const] };
    if (!before.ok) {
      logProblems(io, before.problems);
      io.log("gate: check 3 failed before upload; nothing was uploaded");
      return 1;
    }

    // Before any later Wrangler call, the sealed files and configuration must be intact after the dry run.
    if (!bundleIntact(bundle, fingerprint)) {
      logProblems(io, [{ path: worker.name, rule: "file-changed" }]);
      io.log("gate: the sealed files or config are not intact after the dry run; nothing was uploaded or changed");
      return 1;
    }

    if (args.command === "triggers") return await applyTriggers(io, bundle, tag, options, api);
    return await uploadVerifyPromote(io, bundle, options, api, worker);
  } finally {
    rmSync(bundle.dir, { recursive: true, force: true });
  }
}

type ApiOptions = { accountId: string; apiToken: string; fetch: Fetch };

/**
 * `compare` (ADR-0049 amendment): writes the step output `same=true` when the live site is this build and in order,
 * which is the only thing that skips the workflow's deploy step. It runs no Wrangler and only reads from Cloudflare.
 * Anything else, a read that fails included, writes nothing and still exits 0, so the deploy step runs.
 */
async function compareWithLive(io: CliIo, tag: string, api: ApiOptions): Promise<number> {
  const problems = await liveDifferences(tag, api);
  if (problems.length > 0) {
    logProblems(io, problems);
    io.log("gate: the live site is not confirmed to be this build; the deploy step decides what happens");
    return 0;
  }
  if (io.env.GITHUB_OUTPUT) appendFileSync(io.env.GITHUB_OUTPUT, "same=true\n");
  io.log("gate: the live site already is this build and is in order; there is nothing to deploy");
  return 0;
}

/**
 * Why the live Worker is not known to be exactly what a deploy of the build tagged `tag` would leave; empty when it
 * is. Each read is tried once (seven at most, which the deploy job's time limit allows for): a retry would only save a
 * deploy that is harmless. The remote tag is never printed (S6-3).
 */
async function liveDifferences(tag: string, api: ApiOptions): Promise<readonly Problem[]> {
  const path = PUBLIC_SITE.name;
  const before = await activeDeployment(PUBLIC_SITE, api);
  if (!before.ok)
    return [before.missing ? { path, rule: "worker-missing" } : deploymentReadProblem(before.status, PUBLIC_SITE.name)];
  const live = soleVersion(before);
  if (!live) return [{ path, rule: "live-version-not-sole" }];
  const tagged = await versionTag(PUBLIC_SITE, api, live);
  if (!tagged.ok && "status" in tagged) return [deploymentReadProblem(tagged.status, PUBLIC_SITE.name)];
  if (!tagged.ok && "untagged" in tagged) return [{ path, rule: "live-version-untagged" }];
  if (!tagged.ok || tagged.tag !== tag) return [{ path, rule: "live-version-not-sealed" }];
  for (const check of [
    () => checkVersion(PUBLIC_SITE, api, live),
    () => checkLive(PUBLIC_SITE, api),
    // As before an upload: preview URLs must be off, workers.dev may be either.
    () => checkSubdomain(PUBLIC_SITE, api, true),
  ]) {
    const result = await check();
    if (!result.ok) return result.problems;
  }
  // Last, so a rollback or a deployment by hand during the reads above is not missed.
  const still = await activeDeployment(PUBLIC_SITE, api);
  if (!still.ok) return [deploymentReadProblem(still.status, PUBLIC_SITE.name)];
  // An empty id proves nothing.
  return still.id && still.id === before.id && soleVersion(still) === live
    ? []
    : [{ path, rule: "deployment-changed" }];
}

/**
 * The one-time `wrangler triggers deploy` after the first deploy, on the same commit (`versions deploy` applies no
 * triggers): it sets workers.dev on and preview URLs off, as the definition says, and uploads no code. Turning
 * workers.dev on serves whatever the Worker already runs, so the live Worker is checked first (security-sol r2, S2-1):
 * the active deployment must be readable (any lookup error but "Worker missing" stops the gate), and the script
 * settings and every version that deployment serves must show exactly the expected bindings and no tail consumer.
 * Then (S5-5) that deployment must be one version at 100% whose `workers/tag` is this build's deploy tag, and it is
 * re-read just before the write. A failing check leaves workers.dev untouched. Afterwards the bindings and the subdomain settings are confirmed again; triggers cannot
 * change bindings, so a mismatch then is reported, not rolled back.
 */
async function applyTriggers(
  io: CliIo,
  bundle: SealedBundle,
  expected: string,
  options: RunOptions,
  api: ApiOptions,
): Promise<number> {
  const before = await activeDeployment(PUBLIC_SITE, api);
  if (!before.ok && before.missing) return workerMissing(io);
  if (!before.ok) {
    logProblems(io, [deploymentReadProblem(before.status, PUBLIC_SITE.name)]);
    io.log("gate: could not read the active deployment; workers.dev was not changed");
    return 1;
  }
  const clean = await deploymentClean(io, api, before.versions);
  if (!clean.ok) {
    logProblems(io, clean.problems);
    io.log(
      onlyApiErrors(clean)
        ? "gate: could not confirm the live Worker; workers.dev was not changed. Check it by hand now"
        : "gate: the live Worker does not match its definition; workers.dev was not changed. Check it by hand now",
    );
    return 1;
  }
  // S5-5: workers.dev goes on only for the site this build sealed, deployed alone at 100% by the gate's deploy.
  const name = PUBLIC_SITE.name;
  const live = soleVersion(before);
  if (!live) {
    logProblems(io, [{ path: name, rule: "live-version-not-sole" }]);
    io.log(
      "gate: the active deployment is not one version at 100%; workers.dev was not changed. Run deploy-public " +
        "first, then apply_triggers",
    );
    return 1;
  }
  const tagged = await versionTag(PUBLIC_SITE, api, live);
  // The remote tag is never printed (sol security r4, S6-3): an operator may have set it to anything.
  const notSealed = (): number => {
    logProblems(io, [{ path: name, rule: "live-version-not-sealed" }]);
    io.log(
      `gate: version ${live} is not the site this build sealed (its tag is not ${expected}); workers.dev was not ` +
        "changed. Run deploy-public for this build first, then apply_triggers",
    );
    return 1;
  };
  if (!tagged.ok) {
    if ("foreign" in tagged) return notSealed();
    if ("untagged" in tagged) {
      logProblems(io, [{ path: name, rule: "live-version-untagged" }]);
      io.log(
        `gate: version ${live} has no workers/tag, so it was not uploaded by deploy-public (a dashboard ` +
          "placeholder?); workers.dev was not changed. Run deploy-public first, then apply_triggers",
      );
    } else {
      logProblems(io, [deploymentReadProblem(tagged.status, PUBLIC_SITE.name)]);
      io.log(`gate: could not read version ${live}'s tag; workers.dev was not changed`);
    }
    return 1;
  }
  if (tagged.tag !== expected) return notSealed();
  // Compare and swap: the deployment checked above must still be the active one immediately before the write.
  const still = await activeDeployment(PUBLIC_SITE, api);
  if (!still.ok) {
    logProblems(io, [deploymentReadProblem(still.status, PUBLIC_SITE.name)]);
    io.log("gate: could not re-read the active deployment; workers.dev was not changed");
    return 1;
  }
  if (still.id !== before.id) {
    logProblems(io, [{ path: name, rule: "deployment-changed" }]);
    io.log("gate: the active deployment changed while it was checked; workers.dev was not changed");
    return 1;
  }
  const result = await runWrangler(bundle, "triggers", options);
  logWranglerCodes(io, result);
  io.log(`gate: wrangler triggers deploy exited with ${result.exitCode}`);
  const liveCheck = await confirmed(io, () => checkLive(PUBLIC_SITE, api));
  const subdomain = await confirmed(io, () => checkSubdomain(PUBLIC_SITE, api));
  if (!liveCheck.ok || !subdomain.ok) {
    logProblems(io, [...liveCheck.problems, ...subdomain.problems]);
    io.log("gate: the live Worker does not match its definition; nothing was rolled back. Check it by hand now");
    return 1;
  }
  io.log("gate: the live Worker shows the expected bindings, workers.dev and preview-URL settings");
  return result.exitCode === 0 ? 0 : 1;
}

/** The problem for an unreadable active deployment, with the HTTP status when the reply had one. */
function deploymentReadProblem(status: number | undefined, name: string): Problem {
  // A malformed 200 has no status worth printing (Problem.status: "not 200"), as apiError in check3.ts (Neon N13).
  return status === undefined || status === 200
    ? { path: name, rule: "live-api-error" }
    : { path: name, rule: "live-api-error", status };
}

/**
 * The script settings and every version in `versions` (one active deployment's) checked clean, each API error
 * retried. One problem per rule, sorted.
 */
async function deploymentClean(
  io: CliIo,
  api: ApiOptions,
  versions: ReadonlyArray<{ id: string }>,
): Promise<CheckResult> {
  const results = [await confirmed(io, () => checkLive(PUBLIC_SITE, api))];
  for (const { id } of versions) results.push(await confirmed(io, () => checkVersion(PUBLIC_SITE, api, id)));
  const problems = [...new Map(results.flatMap((r) => r.problems).map((p) => [p.rule, p])).values()].sort((a, b) =>
    a.rule < b.rule ? -1 : 1,
  );
  return { ok: results.every((r) => r.ok), problems };
}

/** The one-time owner steps when the Worker does not exist yet: `versions upload` cannot create it. */
function workerMissing(io: CliIo): number {
  logProblems(io, [{ path: PUBLIC_SITE.name, rule: "worker-missing" }]);
  io.log(
    `gate: the ${PUBLIC_SITE.name} Worker does not exist yet, and wrangler versions upload cannot create it. ` +
      `One-time owner steps: create a Worker named ${PUBLIC_SITE.name} in the Cloudflare dashboard and turn its ` +
      "workers.dev and Preview URLs off, run deploy-public, then run deploy-public with apply_triggers on the same " +
      "commit. Nothing was uploaded",
  );
  return 1;
}

/** Problems with a script-level setting, which a rollback to another version would not undo. */
const SCRIPT_SETTING_RULES: ReadonlySet<string> = new Set([
  "live-tail-consumers",
  "live-logpush",
  "live-observability-export",
  "live-api-error",
]);

const onlyApiErrors = (result: CheckResult): boolean => result.problems.every((p) => p.rule === "live-api-error");

/** A check result that may only be waiting for Cloudflare to show a write that was just made. */
type PendingResult = CheckResult & { pending?: true };

/** Reads, in all, while the active deployment has not yet converged to the version just written (Neon N5). */
const CONVERGE_TRIES = 5;

/**
 * Runs `check` until it passes or finds a definite problem. A `pending` result (the deployments endpoint still shows
 * the earlier deployment just after a write) is retried up to CONVERGE_TRIES reads, and an API error alone up to
 * LIVE_TRIES reads, each with its own counter (Neon N12: a transient API error after the convergence reads still gets
 * its retries). The wait grows by RETRY_WAIT_MS with each retry of the same kind, so one confirmation waits at most
 * 2 + 4 + 6 + 8 s for convergence and 2 + 4 s for API errors: 26 s, in at most 7 reads.
 */
async function confirmed(io: CliIo, check: () => Promise<PendingResult>): Promise<PendingResult> {
  const sleep = io.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  let pendingRetries = 0;
  let apiRetries = 0;
  let result = await check();
  while (!result.ok) {
    let retry: number;
    if (result.pending && pendingRetries < CONVERGE_TRIES - 1) retry = ++pendingRetries;
    else if (!result.pending && onlyApiErrors(result) && apiRetries < LIVE_TRIES - 1) retry = ++apiRetries;
    else break;
    await sleep(RETRY_WAIT_MS * retry);
    result = await check();
  }
  return result;
}

/**
 * The active deployment must be `expected` alone at 100%, then the live settings must match. A deployment still
 * showing something else is pending (retried) and, when the retries run out, `unconverged`; an unreadable reply
 * keeps its HTTP status.
 */
function convergedLive(
  worker: AssetsOnlyWorker,
  api: ApiOptions,
  expected: string,
  unconverged: Rule,
): () => Promise<PendingResult> {
  return async () => {
    const active = await activeDeployment(worker, api);
    if (!active.ok) return { ok: false, problems: [deploymentReadProblem(active.status, worker.name)] };
    if (soleVersion(active) !== expected) {
      return { ok: false, pending: true, problems: [{ path: worker.name, rule: unconverged }] };
    }
    return checkLive(worker, api);
  };
}

/**
 * Check 3 around the upload, in the order that keeps an unchecked version from ever serving traffic:
 * 1. read the active deployment (the version to return to, and the compare-and-swap mark);
 * 2. `wrangler versions upload`: a new version with no traffic;
 * 3. confirm that exact version's bindings and the script's tail consumers through the API;
 * 4. re-read the active deployment: if anything else deployed meanwhile, stop with `deployment-changed`;
 * 5. `wrangler versions deploy <id>@100%`;
 * 6. confirm the new version is the active one and the live settings match.
 * A version that fails 3 is never promoted. Step 6 failing on a definite mismatch is a change after promotion: the
 * gate rolls back only to the previous version by id, only if that version itself checks clean, and only while the
 * new version's deployment is still the active one, re-read immediately before the rollback (compare and swap on
 * the deployment id, security-sol r2 S2-2). Every API error is retried, then fails without changing anything. The
 * remaining gap is a write by someone else between that last read and Wrangler's own write (under a second); the
 * CI workflow's concurrency group serialises the gate's own runs, and the owner promoting from the dashboard at that
 * moment is the accepted single-operator case (`README.md`, "Concurrent deployments").
 */
async function uploadVerifyPromote(
  io: CliIo,
  bundle: SealedBundle,
  options: RunOptions,
  api: ApiOptions,
  worker: AssetsOnlyWorker,
): Promise<number> {
  const name = worker.name;
  const before = await activeDeployment(worker, api);
  if (!before.ok && before.missing) {
    if (worker === PUBLIC_SITE) return workerMissing(io);
    logProblems(io, [{ path: name, rule: "worker-missing" }]);
    return 1;
  }
  if (!before.ok) {
    logProblems(io, [deploymentReadProblem(before.status, name)]);
    io.log("gate: could not read the active deployment; nothing was uploaded");
    return 1;
  }
  // Preview URLs on would serve even a version the gate then refuses, so they must be off before any upload.
  // Workers.dev may be off (the first deploy, S5-5) or on; preview URLs must be off either way.
  const subdomain = await confirmed(io, () => checkSubdomain(worker, api, worker === PUBLIC_SITE));
  if (!subdomain.ok) {
    logProblems(io, subdomain.problems);
    io.log(
      onlyApiErrors(subdomain)
        ? "gate: could not read the workers.dev and preview-URL settings; nothing was uploaded"
        : worker === PREVIEW_SITE
          ? "gate: preview requires workers.dev on and Preview URLs off; nothing was uploaded"
          : "gate: preview URLs are on (they must be off); turn them off in the dashboard, or, once this build is " +
            "live, run deploy-public with apply_triggers. Nothing was uploaded",
    );
    return 1;
  }
  const previous = soleVersion(before);

  const upload = await runWrangler(bundle, "upload", options);

  logWranglerCodes(io, upload);
  const version = uploadedVersion(`${upload.stdout}\n${upload.stderr}`);
  io.log(`gate: wrangler versions upload exited with ${upload.exitCode}${version ? `, version ${version}` : ""}`);
  if (upload.exitCode !== 0 || !version) {
    io.log("gate: no uploaded version to check; nothing was promoted");
    return 1;
  }

  const checked = await confirmed(io, () => checkVersion(worker, api, version));
  if (!checked.ok) {
    logProblems(io, checked.problems);
    io.log(
      onlyApiErrors(checked)
        ? `gate: could not confirm version ${version}; it was not promoted`
        : `gate: version ${version} failed check 3; it was not promoted`,
    );
    return 1;
  }

  // Compare and swap: the active deployment is re-read immediately before the write, and must be the one read first.
  const still = await activeDeployment(worker, api);
  if (!still.ok) {
    logProblems(io, [deploymentReadProblem(still.status, name)]);
    io.log(`gate: could not re-read the active deployment; version ${version} was not promoted`);
    return 1;
  }
  if (still.id !== before.id) {
    logProblems(io, [{ path: name, rule: "deployment-changed" }]);
    io.log(`gate: the active deployment changed while version ${version} was checked; it was not promoted`);
    return 1;
  }

  const promote = await runWrangler(bundle, "promote", options, version);

  logWranglerCodes(io, promote);
  io.log(`gate: wrangler versions deploy ${version}@100% exited with ${promote.exitCode}`);

  const live = await confirmed(io, convergedLive(worker, api, version, "deployment-changed"));
  if (live.ok) {
    const confirmedAt = new Date().toISOString();
    io.log(`gate: version ${version} is live and shows the expected bindings (${confirmedAt})`);
    if (promote.exitCode === 0 && io.env.GITHUB_OUTPUT) {
      try {
        appendFileSync(io.env.GITHUB_OUTPUT, `gate_confirmed_at=${confirmedAt}\n`);
      } catch {
        io.log("gate: deploy confirmation timestamp could not be passed to Lighthouse");
      }
    }
    return promote.exitCode === 0 ? 0 : 1;
  }
  logProblems(io, live.problems);
  if (live.pending) {
    // The wait ran out before the deployments endpoint showed the version (N5a): that is not a check-3 failure of the
    // promoted version, and it may be live a moment later, so it is never rolled back.
    io.log(
      `gate: the active deployment did not show version ${version} within ${CONVERGE_TRIES} reads; not rolling ` +
        "back. Check the live Worker now",
    );
    return 1;
  }
  if (onlyApiErrors(live)) {
    io.log("gate: could not confirm the live Worker after promotion; not rolling back. Check it by hand now");
    return 1;
  }
  if (live.problems.every((p) => SCRIPT_SETTING_RULES.has(p.rule))) {
    // A tail consumer or logpush is a script setting, not part of a version: a rollback would revert good content
    // and leave it.
    io.log(
      "gate: a tail consumer, logpush or an observability export is set on the live Worker; not rolling back " +
        "(it would not remove it). " +
        "Remove it now",
    );
    return 1;
  }
  const active = await activeDeployment(worker, api);
  if (!active.ok) {
    logProblems(io, [deploymentReadProblem(active.status, worker.name)]);
    io.log("gate: could not read the active deployment; not rolling back. Check the live Worker now");
    return 1;
  }
  if (soleVersion(active) !== version) {
    logProblems(io, [{ path: name, rule: "deployment-changed" }]);
    io.log(`gate: version ${version} is not the active one; not rolling back. Check the live Worker now`);
    return 1;
  }
  const target = previous && (await confirmed(io, () => checkVersion(worker, api, previous))).ok ? previous : undefined;
  if (!target) {
    logProblems(io, [{ path: name, rule: "live-after-rollback" }]);
    io.log("gate: no verified previous version to return to; the live Worker needs attention now");
    return 1;
  }
  // Compare and swap again: someone may have deployed while the target was verified; their deployment wins.
  const current = await activeDeployment(worker, api);
  if (!current.ok) {
    logProblems(io, [deploymentReadProblem(current.status, name)]);
    io.log("gate: could not re-read the active deployment; not rolling back. Check the live Worker now");
    return 1;
  }
  if (current.id !== active.id) {
    logProblems(io, [{ path: name, rule: "deployment-changed" }]);
    io.log("gate: another deployment was made while the rollback target was checked; not rolling back over it");
    return 1;
  }
  const rollback = await runWrangler(bundle, "rollback", options, target);
  logWranglerCodes(io, rollback);
  io.log(`gate: wrangler rollback to ${target} exited with ${rollback.exitCode}`);
  const after = await confirmed(io, convergedLive(worker, api, target, "live-after-rollback"));
  if (after.ok) io.log(`gate: rollback confirmed: version ${target} is live and shows the expected bindings`);
  else {
    // Each problem with its HTTP status, as after a promotion (N5b); never a reply's body.
    logProblems(
      io,
      after.problems.filter((p) => p.rule !== "live-after-rollback"),
    );
    logProblems(io, [{ path: name, rule: "live-after-rollback" }]);
    io.log("gate: the live Worker still does not match after the rollback; it needs attention now");
  }
  return 1;
}
