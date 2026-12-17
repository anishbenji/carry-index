import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { waitForCi } from "../src/wait-for-ci.ts";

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
    listing(SUCCESS, { ...SUCCESS, id: 43, conclusion: "failure" }),
    { total_count: 2, workflow_runs: [SUCCESS] },
    {},
  ])("rejects mismatched, ambiguous or malformed results (%j)", async (reply) => {
    await expect(waitForCi(REPO, SHA, async () => reply)).rejects.toThrow("invalid");
  });

  test.each([listing(), listing({ ...SUCCESS, status: "in_progress", conclusion: null })])(
    "times out after 15 minutes when CI is absent or unfinished (%j)",
    async (reply) => {
      const get = vi.fn(async () => reply);
      const rejected = expect(waitForCi(REPO, SHA, get)).rejects.toThrow("timed out");
      await vi.advanceTimersByTimeAsync(15 * 60_000);
      await rejected;
      expect(get).toHaveBeenCalledTimes(60);
      expect(get).toHaveBeenLastCalledWith(expect.any(String), 15_000);
    },
  );

  test("a successful API response after the deadline cannot allow a deploy", async () => {
    const result = waitForCi(REPO, SHA, async () => {
      await new Promise((resolve) => setTimeout(resolve, 900_001));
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
