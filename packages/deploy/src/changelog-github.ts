/**
 * Reads `deploy-public` run attempts from GitHub's public REST API (no token: the repository is public). Every reply
 * is parsed with a schema before use. A run attempt is a release when its production deploy step (the gate step,
 * id `deploy`) succeeded; its finish time is that step's `completed_at` (AGENTS.md, "Changelog").
 */
import { z } from "zod";
import type { DeployAttempt, RunAttempt } from "./changelog.ts";
import { REPO } from "./changelog.ts";
import type { Fetch } from "./check3.ts";

const API = `https://api.github.com/repos/${REPO}/actions`;

/** The gate step's name starts with this; a test holds it to the workflow's step with id `deploy`. */
export const GATE_STEP_PREFIX = "Deploy through the gate";

/** A re-run of an older run can deploy only while its commit is still main's tip, so a week back is ample. */
const LOOKBACK_MS = 7 * 24 * 60 * 60 * 1000;
/** A page of 100 runs is about 1.1 MB, over the gate fetch's 1 MiB reply cap; 30 is about 350 KB. */
const RUNS_PER_PAGE = 30;
const MAX_PAGES = 20;
const JOBS_PER_PAGE = 100;

const instant = z.iso.datetime();

const Run = z.object({
  id: z.number().int().positive(),
  run_attempt: z.number().int().positive(),
  head_sha: z.string().regex(/^[0-9a-f]{40}$/),
  created_at: instant,
  updated_at: instant,
});

const RunsPage = z.object({ workflow_runs: z.array(Run) });

const Jobs = z.object({
  jobs: z.array(
    z.object({
      name: z.string(),
      steps: z
        .array(z.object({ name: z.string(), conclusion: z.string().nullable(), completed_at: instant.nullable() }))
        .optional(),
    }),
  ),
});

async function get(path: string, fetch: Fetch): Promise<unknown> {
  const response = await fetch(`${API}${path}`, {
    method: "GET",
    headers: {
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "user-agent": "carry-index-changelog",
    },
  });
  if (response.status !== 200) throw new Error(`changelog: GitHub answered ${response.status} for ${path}`);
  return JSON.parse(await response.text()) as unknown;
}

/** When the attempt's production deploy step finished, or null if it did not succeed. */
export function deployedAt(data: unknown): string | null {
  const deploy = Jobs.parse(data).jobs.find((job) => job.name === "deploy");
  const gate = deploy?.steps?.find((step) => step.name.startsWith(GATE_STEP_PREFIX));
  return gate?.conclusion === "success" && gate.completed_at ? gate.completed_at : null;
}

async function attemptsOf(run: z.infer<typeof Run>, fetch: Fetch): Promise<DeployAttempt[]> {
  const found: DeployAttempt[] = [];
  for (let attempt = 1; attempt <= run.run_attempt; attempt++) {
    const at = deployedAt(await get(`/runs/${run.id}/attempts/${attempt}/jobs?per_page=${JOBS_PER_PAGE}`, fetch));
    if (at) found.push({ runId: run.id, attempt, headSha: run.head_sha, deployedAt: at });
  }
  return found;
}

/** One recorded attempt; refuses one that did not deploy, since a release must have. */
export async function fetchAttempt(which: RunAttempt, fetch: Fetch): Promise<DeployAttempt> {
  const run = Run.parse(await get(`/runs/${which.runId}`, fetch));
  if (which.attempt > run.run_attempt) throw new Error(`changelog: run ${run.id} has no attempt ${which.attempt}`);
  const at = deployedAt(await get(`/runs/${run.id}/attempts/${which.attempt}/jobs?per_page=${JOBS_PER_PAGE}`, fetch));
  if (!at) throw new Error(`changelog: run ${run.id} attempt ${which.attempt} did not deploy`);
  return { runId: run.id, attempt: which.attempt, headSha: run.head_sha, deployedAt: at };
}

/** Every attempt that deployed, of each run on main updated at or after `since` (an ISO instant). */
export async function fetchDeployAttempts(since: string, fetch: Fetch): Promise<DeployAttempt[]> {
  const sinceMs = Date.parse(instant.parse(since));
  const found: DeployAttempt[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const { workflow_runs: runs } = RunsPage.parse(
      await get(`/workflows/deploy-public.yml/runs?branch=main&per_page=${RUNS_PER_PAGE}&page=${page}`, fetch),
    );
    for (const run of runs) {
      if (Date.parse(run.updated_at) >= sinceMs) found.push(...(await attemptsOf(run, fetch)));
    }
    const oldest = runs[runs.length - 1];
    if (runs.length < RUNS_PER_PAGE || !oldest || Date.parse(oldest.created_at) < sinceMs - LOOKBACK_MS) return found;
  }
  throw new Error(
    `changelog: more than ${MAX_PAGES * RUNS_PER_PAGE} deploy runs since ${since}; release in smaller steps`,
  );
}
