/** Reading deploy attempts from the GitHub API, against a fake fetch with synthetic runs. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";
import { deployedAt, fetchAttempt, fetchDeployAttempts, GATE_STEP_PREFIX } from "../src/changelog-github.ts";
import type { Fetch } from "../src/check3.ts";
import { REPO_ROOT } from "./helpers.ts";

const HEAD = "b".repeat(40);
const API = "https://api.github.com/repos/anishbenji/carry-index/actions";

function jobs(gate: { conclusion: string | null; completed_at: string | null } | null) {
  return {
    total_count: 2,
    jobs: [
      { name: "build", steps: [{ name: "Build", conclusion: "success", completed_at: "2026-12-01T04:00:00Z" }] },
      {
        name: "deploy",
        steps: gate
          ? [
              { name: `${GATE_STEP_PREFIX} (seal, scan)`, ...gate },
              { name: "Live size check", conclusion: "failure", completed_at: "2026-12-01T04:31:00Z" },
            ]
          : [],
      },
    ],
  };
}

function run(id: number, attempts: number, created: string, updated: string) {
  return { id, run_attempt: attempts, head_sha: HEAD, created_at: created, updated_at: updated };
}

/** A fetch that answers from `routes` (path after the API root) and records each path it was asked for. */
function fakeFetch(routes: Record<string, unknown>) {
  const asked: string[] = [];
  const fetch: Fetch = async (url) => {
    const path = url.replace(API, "");
    asked.push(path);
    const body = routes[path];
    return { status: body === undefined ? 404 : 200, text: async () => JSON.stringify(body ?? {}) };
  };
  return { fetch, asked };
}

describe("when a run attempt put a build live", () => {
  test("the production deploy step's finish time, when it succeeded", () => {
    expect(deployedAt(jobs({ conclusion: "success", completed_at: "2026-12-01T04:30:00Z" }))).toBe(
      "2026-12-01T04:30:00Z",
    );
  });

  test.each([
    ["the gate step failed", jobs({ conclusion: "failure", completed_at: "2026-12-01T04:30:00Z" })],
    ["the gate step was skipped", jobs({ conclusion: "skipped", completed_at: null })],
    ["the deploy job never reached the gate step", jobs(null)],
  ])("none when %s", (_, data) => {
    expect(deployedAt(data)).toBeNull();
  });

  test("refuses a reply that is not a jobs list", () => {
    expect(() => deployedAt({ jobs: "no" })).toThrow();
  });

  test("the prefix names the workflow's production deploy step (id: deploy)", () => {
    const workflow = parse(readFileSync(join(REPO_ROOT, ".github/workflows/deploy-public.yml"), "utf8")) as {
      jobs: { deploy: { steps: { id?: string; name?: string }[] } };
    };
    const gate = workflow.jobs.deploy.steps.filter((step) => step.name?.startsWith(GATE_STEP_PREFIX));
    expect(gate.map((step) => step.id)).toStrictEqual(["deploy"]);
  });
});

describe("fetching deploy attempts", () => {
  test("one attempt: its commit and finish time", async () => {
    const { fetch } = fakeFetch({
      "/runs/7": run(7, 1, "2026-12-01T04:00:00Z", "2026-12-01T04:40:00Z"),
      "/runs/7/attempts/1/jobs?per_page=100": jobs({ conclusion: "success", completed_at: "2026-12-01T04:30:00Z" }),
    });
    expect(await fetchAttempt({ runId: 7, attempt: 1 }, fetch)).toStrictEqual({
      runId: 7,
      attempt: 1,
      headSha: HEAD,
      deployedAt: "2026-12-01T04:30:00Z",
    });
  });

  test("every attempt of each run active since the cutoff, keeping only those that deployed", async () => {
    const { fetch, asked } = fakeFetch({
      "/workflows/deploy-public.yml/runs?branch=main&per_page=30&page=1": {
        total_count: 3,
        workflow_runs: [
          run(9, 2, "2026-12-01T06:00:00Z", "2026-12-01T07:00:00Z"),
          run(8, 1, "2026-12-01T05:00:00Z", "2026-12-01T05:10:00Z"),
          run(6, 1, "2026-11-20T05:00:00Z", "2026-11-20T05:10:00Z"),
        ],
      },
      "/runs/9/attempts/1/jobs?per_page=100": jobs({ conclusion: "failure", completed_at: "2026-12-01T06:20:00Z" }),
      "/runs/9/attempts/2/jobs?per_page=100": jobs({ conclusion: "success", completed_at: "2026-12-01T06:50:00Z" }),
      "/runs/8/attempts/1/jobs?per_page=100": jobs({ conclusion: "success", completed_at: "2026-12-01T05:05:00Z" }),
    });
    const attempts = await fetchDeployAttempts("2026-12-01T04:30:00Z", fetch);
    expect(attempts.map((a) => [a.runId, a.attempt, a.deployedAt])).toStrictEqual([
      [9, 2, "2026-12-01T06:50:00Z"],
      [8, 1, "2026-12-01T05:05:00Z"],
    ]);
    // Run 6 went quiet long before the cutoff: its jobs are never fetched, and no second page is asked for.
    expect(asked.filter((path) => path.startsWith("/runs/6") || path.endsWith("page=2"))).toStrictEqual([]);
  });

  test("refuses a reply GitHub did not send with 200", async () => {
    const { fetch } = fakeFetch({});
    await expect(fetchAttempt({ runId: 7, attempt: 1 }, fetch)).rejects.toThrow(/404/);
  });

  test("refuses a run whose commit is not a full SHA", async () => {
    const { fetch } = fakeFetch({
      "/runs/7": { ...run(7, 1, "2026-12-01T04:00:00Z", "2026-12-01T04:40:00Z"), head_sha: "main" },
    });
    await expect(fetchAttempt({ runId: 7, attempt: 1 }, fetch)).rejects.toThrow();
  });
});
