import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { WAIT_MS, waitForCi } from "../src/wait-for-ci.ts";
import { REPO_ROOT, tempDir } from "./helpers.ts";

const SHA = "a".repeat(40);
const REPO = "synthetic-owner/synthetic-repo";
const SUCCESS = {
  id: 42,
  path: ".github/workflows/ci.yml",
  head_branch: "main",
  head_sha: SHA,
  event: "push",
  status: "completed",
  conclusion: "success",
};

function listing(...runs: unknown[]) {
  return { total_count: runs.length, workflow_runs: runs };
}

describe("deploy-public waits for push CI", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  test("a later deploy can use a completed main push without waiting or filtering by deploy time", async () => {
    const get = vi.fn(async () => listing(SUCCESS));
    await expect(waitForCi(REPO, SHA, get)).resolves.toBe(42);
    expect(get).toHaveBeenCalledExactlyOnceWith(
      `repos/${REPO}/actions/workflows/ci.yml/runs?event=push&branch=main&head_sha=${SHA}`,
      30_000,
    );
  });

  test.each(["main", "refs/heads/main"])("accepts a CI path with ref suffix @%s", async (ref) => {
    const get = async () => listing({ ...SUCCESS, path: `${SUCCESS.path}@${ref}` });
    await expect(waitForCi(REPO, SHA, get)).resolves.toBe(42);
  });

  test("waits through delayed listing, queueing and execution", async () => {
    const get = vi
      .fn(async () => listing(SUCCESS))
      .mockResolvedValueOnce(listing())
      .mockResolvedValueOnce(listing({ ...SUCCESS, status: "queued", conclusion: null }))
      .mockResolvedValueOnce(listing({ ...SUCCESS, status: "in_progress", conclusion: null }));
    const result = waitForCi(REPO, SHA, get);
    await vi.advanceTimersByTimeAsync(44_999);
    expect(get).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toBe(42);
  });

  test.each(["failure", "cancelled", "timed_out", "neutral", "skipped", null])(
    "fails immediately on completed CI with conclusion %s",
    async (conclusion) => {
      const get = vi.fn(async () => listing({ ...SUCCESS, conclusion }));
      await expect(waitForCi(REPO, SHA, get)).rejects.toThrow("CI run 42");
      expect(get).toHaveBeenCalledTimes(1);
    },
  );

  test.each([
    listing({ ...SUCCESS, head_sha: "b".repeat(40) }),
    listing({ ...SUCCESS, head_branch: "other" }),
    listing({ ...SUCCESS, event: "pull_request" }),
    listing({ ...SUCCESS, path: ".github/workflows/other.yml" }),
    listing({ ...SUCCESS, path: ".github/workflows/other.yml@main" }),
    listing({ ...SUCCESS, path: ".github/workflows/ci.yml@" }),
    listing({ ...SUCCESS, path: ".github/workflows/ci.yml@refs/heads/topic" }),
    listing({ ...SUCCESS, path: ".github/workflows/ci.yml@topic" }),
    listing(SUCCESS, { ...SUCCESS, id: 43, conclusion: "failure" }),
    { total_count: 2, workflow_runs: [SUCCESS] },
    {},
  ])("rejects mismatched, ambiguous or malformed results (%j)", async (reply) => {
    await expect(waitForCi(REPO, SHA, async () => reply)).rejects.toThrow("invalid");
  });

  test.each([listing(), listing({ ...SUCCESS, status: "in_progress", conclusion: null })])(
    "times out at the polling limit when CI is absent or unfinished (%j)",
    async (reply) => {
      const get = vi.fn(async () => reply);
      const rejected = expect(waitForCi(REPO, SHA, get)).rejects.toThrow("timed out");
      await vi.advanceTimersByTimeAsync(WAIT_MS);
      await rejected;
      expect(get).toHaveBeenCalledTimes(WAIT_MS / 15_000);
      expect(get).toHaveBeenLastCalledWith(expect.any(String), 15_000);
    },
  );

  test("a successful API response after the deadline cannot allow a deploy", async () => {
    const result = waitForCi(REPO, SHA, async () => {
      await new Promise((resolve) => setTimeout(resolve, WAIT_MS + 1));
      return listing(SUCCESS);
    });
    const rejected = expect(result).rejects.toThrow("timed out");
    await vi.runAllTimersAsync();
    await rejected;
  });

  test("fails closed on API failure", async () => {
    await expect(
      waitForCi(REPO, SHA, async () => {
        throw new Error("unavailable");
      }),
    ).rejects.toThrow("unavailable");
  });

  test("never queries an empty or abbreviated SHA", async () => {
    const get = vi.fn(async () => listing(SUCCESS));
    for (const sha of ["", SHA.slice(0, 8)]) await expect(waitForCi(REPO, sha, get)).rejects.toThrow("GITHUB_SHA");
    expect(get).not.toHaveBeenCalled();
  });
});

describe("public CI wait logs", () => {
  test.each([
    ["echo synthetic-detail >&2; exit 1", "GitHub CI request failed"],
    ["echo synthetic-detail", "invalid JSON from GitHub"],
    [
      `echo '${JSON.stringify(listing({ ...SUCCESS, conclusion: "synthetic-detail" }))}'`,
      `CI run 42 for ${SHA} concluded unknown`,
    ],
    [
      `echo '${JSON.stringify(listing({ ...SUCCESS, conclusion: "cancelled" }))}'`,
      `CI run 42 for ${SHA} concluded cancelled`,
    ],
  ])("prints only the safe diagnostic for %s", (command, message) => {
    const dir = tempDir();
    try {
      writeFileSync(join(dir.root, "gh"), `#!/bin/sh\n${command}\n`, { mode: 0o755 });
      const result = spawnSync(process.execPath, [join(REPO_ROOT, "packages/deploy/src/wait-for-ci.ts")], {
        env: { PATH: dir.root, GITHUB_REPOSITORY: REPO, GITHUB_SHA: SHA },
        encoding: "utf8",
      });
      expect(result.status).toBe(1);
      expect(result.stdout).toBe("");
      expect(result.stderr).toBe(`deploy-public: ${message}\n`);
    } finally {
      dir.cleanup();
    }
  });
});
