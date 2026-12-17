import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { z } from "zod";

const WAIT_MS = 15 * 60_000;
const POLL_MS = 15_000;
const exec = promisify(execFile);

async function github(path: string, timeout: number): Promise<unknown> {
  const { stdout } = await exec("gh", ["api", "--hostname", "github.com", path], { timeout });
  return JSON.parse(stdout);
}

export async function waitForCi(repo: string, sha: string, get = github): Promise<number> {
  if (!repo) throw new Error("GITHUB_REPOSITORY is required");
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error("GITHUB_SHA is not a commit id");

  const path = `repos/${repo}/actions/workflows/ci.yml/runs?event=push&branch=main&head_sha=${sha}`;
  const run = z.object({
    id: z.int().positive(),
    path: z.literal(".github/workflows/ci.yml"),
    head_branch: z.literal("main"),
    head_sha: z.literal(sha),
    event: z.literal("push"),
    status: z.string(),
    conclusion: z.string().nullable(),
  });
  // A re-run updates the same run. Never select an older success from an ambiguous listing.
  const listing = z.object({ total_count: z.int(), workflow_runs: z.array(run).max(1) });
  const deadline = performance.now() + WAIT_MS;
  const remaining = () => Math.ceil(deadline - performance.now());
  for (let budget = remaining(); budget > 0; budget = remaining()) {
    const reply = await get(path, Math.min(30_000, budget));
    if (remaining() <= 0) break;
    const result = listing.safeParse(reply);
    if (!result.success || result.data.total_count !== result.data.workflow_runs.length) {
      throw new Error(`invalid or ambiguous push CI listing for ${sha}`);
    }
    const current = result.data.workflow_runs[0];
    if (current?.status === "completed") {
      if (current.conclusion === "success") return current.id;
      throw new Error(`CI run ${current.id} for ${sha} concluded ${current.conclusion}`);
    }
    await new Promise((resolve) => setTimeout(resolve, Math.min(POLL_MS, remaining())));
  }
  throw new Error(`timed out waiting for a successful main push CI run for ${sha}`);
}

if (import.meta.main) {
  try {
    const id = await waitForCi(process.env.GITHUB_REPOSITORY ?? "", process.env.GITHUB_SHA ?? "");
    console.log(`deploy-public: CI run ${id} succeeded`);
  } catch (error) {
    console.error(`deploy-public: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
