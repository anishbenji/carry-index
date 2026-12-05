/** Reading deploy attempts through the GitHub CLI, against a fake `gh` with synthetic runs. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";
import type { GhResult } from "../src/changelog-github.ts";
import { deployedAt, fetchAttempt, fetchDeployAttempts, GATE_STEP_PREFIX, githubCli } from "../src/changelog-github.ts";
import { REPO_ROOT } from "./helpers.ts";

const HEAD = "b".repeat(40);
const ACTIONS = "repos/anishbenji/carry-index/actions";

type Gate = { conclusion: string | null; completed_at: string | null };

/** An attempt's jobs list; `deployAttempt` is the attempt the deploy job itself ran in (re-run-failed-jobs keeps it). */
function jobs(gate: Gate | null, attempt = 1, deployAttempt = attempt) {
  return {
    total_count: 2,
    jobs: [
      {
        name: "build",
        run_attempt: attempt,
        steps: [{ name: "Build", conclusion: "success", completed_at: "2026-12-01T04:00:00Z" }],
      },
      {
        name: "deploy",
        run_attempt: deployAttempt,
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

const ok = (completed_at: string): Gate => ({ conclusion: "success", completed_at });

function run(id: number, attempts: number, created: string, updated: string) {
  return { id, run_attempt: attempts, head_sha: HEAD, created_at: created, updated_at: updated };
}

/**
 * A fake `gh`: answers `gh auth status` with `auth`, and `gh api [--paginate --slurp] <path>` from `routes` (a
 * paginated path's value is its list of pages). Records every `gh api` path asked for.
 */
function fakeGh(routes: Record<string, unknown>, auth: GhResult = { status: 0, stdout: "", stderr: "" }) {
  const asked: string[] = [];
  const calls: (readonly string[])[] = [];
  const gh = (args: readonly string[]): GhResult => {
    calls.push(args);
    if (args[0] === "auth") return auth;
    const path = args[args.length - 1] ?? "";
    asked.push(path);
    const body = routes[path];
    if (body === undefined) return { status: 1, stdout: "", stderr: "gh: Not Found (HTTP 404)" };
    return { status: 0, stdout: JSON.stringify(body), stderr: "" };
  };
  return { client: githubCli(gh), asked, calls };
}

describe("when a run attempt put a build live", () => {
  test("the production deploy step's finish time, when it succeeded", () => {
    expect(deployedAt(jobs(ok("2026-12-01T04:30:00Z")), 1)).toBe("2026-12-01T04:30:00Z");
  });

  test.each([
    ["the gate step failed", jobs({ conclusion: "failure", completed_at: "2026-12-01T04:30:00Z" })],
    ["the gate step was skipped", jobs({ conclusion: "skipped", completed_at: null })],
    ["the deploy job never reached the gate step", jobs(null)],
  ])("none when %s", (_, data) => {
    expect(deployedAt(data, 1)).toBeNull();
  });

  // Review r1 (independent): "Re-run failed jobs" lists the deploy job it did not re-run under the new attempt,
  // with attempt 1's gate step; that attempt deployed nothing.
  test("none when the deploy job was carried over from an earlier attempt", () => {
    expect(deployedAt(jobs(ok("2026-12-01T04:30:00Z"), 2, 1), 2)).toBeNull();
  });

  test("refuses a reply that is not a jobs list", () => {
    expect(() => deployedAt({ jobs: "no" }, 1)).toThrow();
  });

  test("the prefix names the workflow's production deploy step (id: deploy)", () => {
    const workflow = parse(readFileSync(join(REPO_ROOT, ".github/workflows/deploy-public.yml"), "utf8")) as {
      jobs: { deploy: { steps: { id?: string; name?: string }[] } };
    };
    const gate = workflow.jobs.deploy.steps.filter((step) => step.name?.startsWith(GATE_STEP_PREFIX));
    expect(gate.map((step) => step.id)).toStrictEqual(["deploy"]);
  });
});

describe("the GitHub CLI", () => {
  test("refuses, saying how to fix it, when gh is not installed", () => {
    const missing = Object.assign(new Error("spawnSync gh ENOENT"), { code: "ENOENT" });
    const { client } = fakeGh({}, { status: null, stdout: "", stderr: "", error: missing });
    expect(() => fetchAttempt({ runId: 7, attempt: 1 }, client)).toThrow(/not installed.*gh auth login/);
  });

  test("refuses, saying how to fix it, when gh is not logged in", () => {
    const { client } = fakeGh({}, { status: 1, stdout: "", stderr: "You are not logged into any GitHub hosts." });
    expect(() => fetchAttempt({ runId: 7, attempt: 1 }, client)).toThrow(/not logged in.*gh auth login/);
  });

  // Review r3 (Sol): gh before 2.57.0 has no `auth status --active`; that is an old gh, not a missing sign-in.
  test("says to upgrade gh when it does not know --active", () => {
    const { client } = fakeGh({}, { status: 1, stdout: "", stderr: "unknown flag: --active\n\nUsage: gh auth status" });
    expect(() => fetchAttempt({ runId: 7, attempt: 1 }, client)).toThrow(/upgrade gh to 2\.57\.0 or later/);
  });

  test("refuses when a request fails, with gh's message", () => {
    const { client } = fakeGh({});
    expect(() => fetchAttempt({ runId: 7, attempt: 1 }, client)).toThrow(/HTTP 404/);
  });

  test("counts its requests, one per page", () => {
    const { client } = fakeGh({
      [`${ACTIONS}/workflows/deploy-public.yml/runs?branch=main&created=>=2026-10-31&per_page=100`]: [
        { total_count: 0, workflow_runs: [] },
        { total_count: 0, workflow_runs: [] },
      ],
    });
    fetchDeployAttempts("2026-12-01T04:30:00Z", client);
    expect(client.requests()).toBe(2);
  });

  // Review r2 (Sol): GH_HOST could send the requests to another host than the one checked, and an expired inactive
  // github.com account could fail the check although the active one is fine.
  test("checks the active github.com account and sends every request to github.com", () => {
    const { client, calls } = fakeGh({
      [`${ACTIONS}/runs/7`]: run(7, 1, "2026-12-01T04:00:00Z", "2026-12-01T04:40:00Z"),
    });
    client.get(`${ACTIONS}/runs/7`);
    client.get(`${ACTIONS}/runs/7`);
    expect(calls[0]).toStrictEqual(["auth", "status", "--hostname", "github.com", "--active"]);
    const api = calls.filter((args) => args[0] === "api");
    expect(api).toHaveLength(2);
    for (const args of api) expect(args.slice(0, 3)).toStrictEqual(["api", "--hostname", "github.com"]);
  });
});

describe("fetching deploy attempts", () => {
  test("one attempt: its commit and finish time", () => {
    const { client } = fakeGh({
      [`${ACTIONS}/runs/7`]: run(7, 1, "2026-12-01T04:00:00Z", "2026-12-01T04:40:00Z"),
      [`${ACTIONS}/runs/7/attempts/1/jobs?per_page=100`]: jobs(ok("2026-12-01T04:30:00Z")),
    });
    expect(fetchAttempt({ runId: 7, attempt: 1 }, client)).toStrictEqual({
      runId: 7,
      attempt: 1,
      headSha: HEAD,
      deployedAt: "2026-12-01T04:30:00Z",
    });
  });

  // Review r1 (Sol): a run can be re-run up to 30 days after it began, whatever its age in the listing, so every run
  // created in the 31 days before the cutoff is listed; jobs are read only for runs active since the cutoff.
  test("lists every run created in the 31 days before the cutoff, and reads jobs only for runs active since", () => {
    const { client, asked } = fakeGh({
      [`${ACTIONS}/workflows/deploy-public.yml/runs?branch=main&created=>=2026-10-31&per_page=100`]: [
        {
          total_count: 4,
          workflow_runs: [
            run(9, 2, "2026-12-01T06:00:00Z", "2026-12-01T07:00:00Z"),
            run(8, 1, "2026-12-01T05:00:00Z", "2026-12-01T05:10:00Z"),
            run(7, 1, "2026-11-30T05:00:00Z", "2026-11-30T05:10:00Z"),
          ],
        },
        // Created 25 days before the cutoff, re-run after it: still a release.
        { total_count: 4, workflow_runs: [run(3, 2, "2026-11-06T05:00:00Z", "2026-12-01T08:10:00Z")] },
      ],
      [`${ACTIONS}/runs/9/attempts/1/jobs?per_page=100`]: jobs({ conclusion: "failure", completed_at: null }, 1),
      [`${ACTIONS}/runs/9/attempts/2/jobs?per_page=100`]: jobs(ok("2026-12-01T06:50:00Z"), 2),
      [`${ACTIONS}/runs/8/attempts/1/jobs?per_page=100`]: jobs(ok("2026-12-01T05:05:00Z"), 1),
      [`${ACTIONS}/runs/3/attempts/1/jobs?per_page=100`]: jobs(ok("2026-11-06T05:20:00Z"), 1),
      [`${ACTIONS}/runs/3/attempts/2/jobs?per_page=100`]: jobs(ok("2026-12-01T08:00:00Z"), 2),
    });
    const attempts = fetchDeployAttempts("2026-12-01T04:30:00Z", client);
    expect(attempts.map((a) => [a.runId, a.attempt, a.deployedAt])).toStrictEqual([
      [9, 2, "2026-12-01T06:50:00Z"],
      [8, 1, "2026-12-01T05:05:00Z"],
      [3, 1, "2026-11-06T05:20:00Z"],
      [3, 2, "2026-12-01T08:00:00Z"],
    ]);
    expect(asked.filter((path) => path.includes("/runs/7/"))).toStrictEqual([]);
  });

  // Review r2 (Sol): a filtered run listing returns at most 1,000 runs however it is paged, so at the cap some may be
  // missing; this repository has about 250 runs in 31 days.
  test("refuses a run listing at GitHub's 1,000-result cap", () => {
    const { client } = fakeGh({
      [`${ACTIONS}/workflows/deploy-public.yml/runs?branch=main&created=>=2026-10-31&per_page=100`]: [
        { total_count: 1000, workflow_runs: [] },
      ],
    });
    expect(() => fetchDeployAttempts("2026-12-01T04:30:00Z", client)).toThrow(/1,000/);
  });

  test("refuses a run whose commit is not a full SHA", () => {
    const { client } = fakeGh({
      [`${ACTIONS}/runs/7`]: { ...run(7, 1, "2026-12-01T04:00:00Z", "2026-12-01T04:40:00Z"), head_sha: "main" },
    });
    expect(() => fetchAttempt({ runId: 7, attempt: 1 }, client)).toThrow();
  });
});
