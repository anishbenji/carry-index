import { execFile } from "node:child_process";
import { setTimeout } from "node:timers/promises";
import { promisify } from "node:util";

const WORKFLOW = "deploy-public.yml";
const WAITING = new Set(["pending", "requested", "queued", "waiting"]);
const RETRY_DELAYS_MS = [0, 2000, 4000, 8000];

interface Dependencies {
  readTip: () => Promise<string>;
  listRuns: (tip: string) => Promise<unknown>;
  sleep: (ms: number) => Promise<void>;
}

function isWaitingPush(run: unknown, tip: string): run is { id: number } {
  return (
    typeof run === "object" &&
    run !== null &&
    "id" in run &&
    typeof run.id === "number" &&
    Number.isSafeInteger(run.id) &&
    run.id > 0 &&
    "path" in run &&
    typeof run.path === "string" &&
    run.path.split("@", 1)[0] === `.github/workflows/${WORKFLOW}` &&
    "event" in run &&
    run.event === "push" &&
    "head_branch" in run &&
    run.head_branch === "main" &&
    "head_sha" in run &&
    run.head_sha === tip &&
    "status" in run &&
    typeof run.status === "string" &&
    WAITING.has(run.status)
  );
}

export async function findWaitingRun(attempt: string, { readTip, listRuns, sleep }: Dependencies): Promise<number> {
  if (attempt !== "1") throw new Error("a stale re-run cannot deploy. Run the workflow again from main");
  const tip = await readTip();
  if (!/^[0-9a-f]{40}$/.test(tip)) throw new Error("main tip is not a commit id");

  // This workflow still holds the concurrency slot. The successor has to be waiting even if the API is late to list it.
  for (const delay of RETRY_DELAYS_MS) {
    if (delay > 0) await sleep(delay);
    const response = await listRuns(tip);
    if (
      typeof response !== "object" ||
      response === null ||
      !("workflow_runs" in response) ||
      !Array.isArray(response.workflow_runs)
    ) {
      throw new Error("invalid workflow run listing from GitHub");
    }
    const match = response.workflow_runs.find((run: unknown) => isWaitingPush(run, tip));
    if (match) return match.id;
  }
  throw new Error(`no waiting push run for main at ${tip}. Run the workflow again from main`);
}

if (import.meta.main) {
  const exec = promisify(execFile);
  const repo = process.env.GITHUB_REPOSITORY;
  try {
    const id = await findWaitingRun(process.env.GITHUB_RUN_ATTEMPT ?? "", {
      readTip: async () => {
        if (!repo) throw new Error("GITHUB_REPOSITORY is required");
        const { stdout } = await exec("git", ["ls-remote", `https://github.com/${repo}`, "refs/heads/main"]);
        return stdout
          .trimEnd()
          .split("\n")
          .map((line) => line.split("\t", 1)[0])
          .join("\n");
      },
      listRuns: async (tip) => {
        const { stdout } = await exec("gh", [
          "api",
          "--hostname",
          "github.com",
          "--method",
          "GET",
          `repos/${repo}/actions/workflows/${WORKFLOW}/runs`,
          "-f",
          "event=push",
          "-f",
          "branch=main",
          "-f",
          `head_sha=${tip}`,
          "-F",
          "per_page=100",
        ]);
        return JSON.parse(stdout) as unknown;
      },
      sleep: (ms) => setTimeout(ms),
    });
    console.log(`deploy-public: push run ${id} is waiting for the tip of main`);
  } catch (error) {
    console.error(`deploy-public: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
