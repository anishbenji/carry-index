import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { findWaitingRun } from "../src/overtaken.ts";

const TIP = "a".repeat(40);
const PENDING = {
  id: 123,
  path: ".github/workflows/deploy-public.yml@refs/heads/main",
  event: "push",
  head_branch: "main",
  head_sha: TIP,
  status: "pending",
};

function dependencies(...runs: unknown[]) {
  return {
    readTip: vi.fn(async () => TIP),
    listRuns: vi.fn(async (_tip: string): Promise<unknown> => ({ workflow_runs: runs })),
    sleep: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
  };
}

describe("the overtaken deploy check", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  test.each(["pending", "requested", "queued", "waiting"])("accepts an eligible %s run", async (status) => {
    const deps = dependencies({ ...PENDING, status });
    await expect(findWaitingRun("1", deps)).resolves.toBe(PENDING.id);
    expect(deps.listRuns).toHaveBeenCalledExactlyOnceWith(TIP);
  });

  test("finds the run when GitHub lists it only after the 2, 4 and 8 second delays", async () => {
    const deps = dependencies(PENDING);
    const reads: number[] = [];
    const start = Date.now();
    deps.listRuns.mockImplementation(async () => {
      reads.push(Date.now() - start);
      return { workflow_runs: reads.length === 4 ? [PENDING] : [] };
    });
    const result = findWaitingRun("1", deps);
    await vi.runAllTimersAsync();
    await expect(result).resolves.toBe(PENDING.id);
    expect(reads).toEqual([0, 2000, 6000, 14000]);
  });

  test("fails after all four reads when no run appears", async () => {
    const deps = dependencies();
    const rejected = expect(findWaitingRun("1", deps)).rejects.toThrow("no waiting push run");
    await vi.runAllTimersAsync();
    await rejected;
    expect(deps.listRuns).toHaveBeenCalledTimes(4);
  });

  test.each([
    { event: "schedule" },
    { path: ".github/workflows/ci.yml" },
    { head_branch: "other-branch" },
    { head_sha: "b".repeat(40) },
    { status: "in_progress" },
    { status: "completed", conclusion: "success" },
  ])("rejects a run with these fields: %j", async (override) => {
    const deps = dependencies({ ...PENDING, ...override });
    const rejected = expect(findWaitingRun("1", deps)).rejects.toThrow("no waiting push run");
    await vi.runAllTimersAsync();
    await rejected;
  });

  test("rejects attempt 2 before reading Git or GitHub, even with an eligible run", async () => {
    const deps = dependencies(PENDING);
    await expect(findWaitingRun("2", deps)).rejects.toThrow("re-run");
    expect(deps.readTip).not.toHaveBeenCalled();
    expect(deps.listRuns).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  test.each(["", "g".repeat(40)])("fails before listing runs for an invalid main tip (%j)", async (tip) => {
    const deps = dependencies(PENDING);
    deps.readTip.mockResolvedValue(tip);
    await expect(findWaitingRun("1", deps)).rejects.toThrow("main tip is not a commit id");
    expect(deps.listRuns).not.toHaveBeenCalled();
  });
});

describe("overtaken command line", () => {
  const script = fileURLToPath(new URL("../src/overtaken.ts", import.meta.url));

  // The job runs this file with plain node; if its entry point were skipped, every stale run would end green.
  test("rejects a re-run when run by node, before reading Git or GitHub", () => {
    const run = spawnSync("node", [script], {
      env: { PATH: process.env.PATH ?? "", GITHUB_RUN_ATTEMPT: "2" },
      encoding: "utf8",
    });
    expect(run.status).toBe(1);
    expect(run.stderr).toContain("deploy-public: a stale re-run cannot deploy");
  });

  // The overtaken job installs nothing, so the script may import Node built-ins only.
  test("imports Node built-ins only", () => {
    const imports = [...readFileSync(script, "utf8").matchAll(/^import .* from "([^"]+)";$/gm)].map((m) => m[1]);
    expect(imports.length).toBeGreaterThan(0);
    for (const name of imports) expect(name).toMatch(/^node:/);
  });
});
