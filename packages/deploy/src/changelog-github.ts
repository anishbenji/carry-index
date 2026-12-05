/**
 * Reads `deploy-public` run attempts through the GitHub CLI (`gh api`), which is signed in as the person releasing:
 * 5,000 requests an hour instead of the 60 an unauthenticated client gets, and this code never sees a token. Every
 * reply is parsed with a schema before use. A run attempt is a release when its production deploy step (the gate
 * step, id `deploy`) succeeded in that attempt; its finish time is that step's `completed_at` (AGENTS.md, "Changelog").
 */
import { spawnSync } from "node:child_process";
import { z } from "zod";
import type { DeployAttempt, RunAttempt } from "./changelog.ts";
import { REPO } from "./changelog.ts";

const ACTIONS = `repos/${REPO}/actions`;

/** The gate step's name starts with this; a test holds it to the workflow's step with id `deploy`. */
export const GATE_STEP_PREFIX = "Deploy through the gate";

/**
 * GitHub lets a run, or any of its jobs, be re-run "up to 30 days after its initial run"
 * (https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs). So a run created more
 * than 30 days before the last recorded release cannot have started a deploy after it. One day more covers a re-run
 * started just inside the limit whose deploy step finished after it (the deploy job's timeout is 90 minutes).
 */
const RERUN_WINDOW_MS = 31 * 24 * 60 * 60 * 1000;

const instant = z.iso.datetime();

const Run = z.object({
  id: z.number().int().positive(),
  run_attempt: z.number().int().positive(),
  head_sha: z.string().regex(/^[0-9a-f]{40}$/),
  created_at: instant,
  updated_at: instant,
});

const RunsPages = z.array(z.object({ total_count: z.number().int().nonnegative(), workflow_runs: z.array(Run) }));

/** A filtered run listing returns at most this many runs, however it is paged (GitHub REST docs, list workflow runs). */
const LISTING_CAP = 1000;

const Jobs = z.object({
  jobs: z.array(
    z.object({
      name: z.string(),
      run_attempt: z.number().int().positive(),
      steps: z
        .array(z.object({ name: z.string(), conclusion: z.string().nullable(), completed_at: instant.nullable() }))
        .optional(),
    }),
  ),
});

/** What one `gh` run returned; `error` is set when it could not start (ENOENT: not installed). */
export interface GhResult {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly error?: Error;
}

export type GhRunner = (args: readonly string[]) => GhResult;

export interface GitHub {
  /** One API request. */
  get(path: string): unknown;
  /** Every page of a list, one request each (`--paginate --slurp`). */
  pages(path: string): unknown[];
  /** How many API requests have been made so far. */
  requests(): number;
}

const runGh: GhRunner = (args) => {
  const result = spawnSync("gh", args, { encoding: "utf8", timeout: 120_000, maxBuffer: 256 * 1024 * 1024 });
  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    ...(result.error ? { error: result.error } : {}),
  };
};

const HEADERS = ["-H", "Accept: application/vnd.github+json", "-H", "X-GitHub-Api-Version: 2022-11-28"];

/** A GitHub API client over `gh`; refuses, with the fix, when `gh` is missing or not signed in to github.com. */
export function githubCli(gh: GhRunner = runGh): GitHub {
  let ready = false;
  let count = 0;
  const call = (args: readonly string[]): string => {
    if (!ready) {
      const auth = gh(["auth", "status", "--hostname", "github.com", "--active"]);
      if (auth.error) {
        throw new Error("changelog: the GitHub CLI (gh) is not installed; install it, then run gh auth login");
      }
      if (auth.status !== 0 && /unknown flag/.test(auth.stderr)) {
        throw new Error("changelog: this gh has no `auth status --active`; upgrade gh to 2.57.0 or later");
      }
      if (auth.status !== 0) throw new Error("changelog: gh is not logged in to github.com; run gh auth login");
      ready = true;
    }
    const result = gh(["api", "--hostname", "github.com", ...HEADERS, ...args]);
    if (result.error || result.status !== 0) {
      throw new Error(
        `changelog: gh api ${args[args.length - 1]} failed: ${(result.stderr || String(result.error)).trim()}`,
      );
    }
    return result.stdout;
  };
  return {
    get(path) {
      const out = call([path]);
      count += 1;
      return JSON.parse(out) as unknown;
    },
    pages(path) {
      const pages = z.array(z.unknown()).parse(JSON.parse(call(["--paginate", "--slurp", path])));
      count += pages.length;
      return pages;
    },
    requests: () => count,
  };
}

/**
 * When the attempt's production deploy step finished, or null if it did not succeed in this attempt. "Re-run failed
 * jobs" lists the jobs it did not re-run under the new attempt too, with their old results; those keep the
 * `run_attempt` they ran in, so a deploy job from an earlier attempt is not this attempt's deploy.
 */
export function deployedAt(data: unknown, attempt: number): string | null {
  const deploy = Jobs.parse(data).jobs.find((job) => job.name === "deploy" && job.run_attempt === attempt);
  const gate = deploy?.steps?.find((step) => step.name.startsWith(GATE_STEP_PREFIX));
  return gate?.conclusion === "success" && gate.completed_at ? gate.completed_at : null;
}

function jobsOf(runId: number, attempt: number, github: GitHub): unknown {
  return github.get(`${ACTIONS}/runs/${runId}/attempts/${attempt}/jobs?per_page=100`);
}

/** One recorded attempt; refuses one that did not deploy, since a release must have. */
export function fetchAttempt(which: RunAttempt, github: GitHub): DeployAttempt {
  const run = Run.parse(github.get(`${ACTIONS}/runs/${which.runId}`));
  if (which.attempt > run.run_attempt) throw new Error(`changelog: run ${run.id} has no attempt ${which.attempt}`);
  const at = deployedAt(jobsOf(run.id, which.attempt, github), which.attempt);
  if (!at) throw new Error(`changelog: run ${run.id} attempt ${which.attempt} did not deploy`);
  return { runId: run.id, attempt: which.attempt, headSha: run.head_sha, deployedAt: at };
}

/**
 * Every attempt that deployed, of each `deploy-public` run on main that could have deployed at or after `since` (an
 * ISO instant): all runs created within the re-run window before it are listed, and the jobs of those updated since
 * are read.
 */
export function fetchDeployAttempts(since: string, github: GitHub): DeployAttempt[] {
  const sinceMs = Date.parse(instant.parse(since));
  const from = new Date(sinceMs - RERUN_WINDOW_MS).toISOString().slice(0, 10);
  const pages = RunsPages.parse(
    github.pages(`${ACTIONS}/workflows/deploy-public.yml/runs?branch=main&created=>=${from}&per_page=100`),
  );
  const total = pages[0]?.total_count ?? 0;
  if (total >= LISTING_CAP) {
    throw new Error(
      `changelog: ${total} deploy runs since ${from}, at or over GitHub's ${LISTING_CAP.toLocaleString("en")}-run listing cap; some may be missing, so release by hand`,
    );
  }
  const found: DeployAttempt[] = [];
  for (const run of pages.flatMap((page) => page.workflow_runs)) {
    if (Date.parse(run.updated_at) < sinceMs) continue;
    for (let attempt = 1; attempt <= run.run_attempt; attempt++) {
      const at = deployedAt(jobsOf(run.id, attempt, github), attempt);
      if (at) found.push({ runId: run.id, attempt, headSha: run.head_sha, deployedAt: at });
    }
  }
  return found;
}
