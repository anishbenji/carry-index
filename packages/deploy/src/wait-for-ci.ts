import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { z } from "zod";

/**
 * Longer than the slowest whole CI run seen on main (18.85 minutes), though the wait starts only after the site is
 * built. The workflow's step limits stay above this and its job limits allow for it (T10), so a slow run ends with this
 * script's message instead of a killed step.
 */
export const WAIT_MS = 25 * 60_000;
const POLL_MS = 15_000;
const exec = promisify(execFile);
const CONCLUSIONS = new Set([
  "action_required",
  "cancelled",
  "failure",
  "neutral",
  "skipped",
  "stale",
  "startup_failure",
  "timed_out",
]);

// Only diagnostics constructed here may reach the public Actions log.
class CiDiagnostic extends Error {}

async function github(path: string, timeout: number): Promise<unknown> {
  let stdout: string;
  try {
    ({ stdout } = await exec("gh", ["api", "--hostname", "github.com", path], { timeout }));
  } catch {
    throw new CiDiagnostic("GitHub CI request failed");
  }
  try {
    return JSON.parse(stdout);
  } catch {
    throw new CiDiagnostic("invalid JSON from GitHub");
  }
}

export async function waitForCi(repo: string, sha: string, get = github): Promise<number> {
  if (!repo) throw new CiDiagnostic("GITHUB_REPOSITORY is required");
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new CiDiagnostic("GITHUB_SHA is not a commit id");

  const path = `repos/${repo}/actions/workflows/ci.yml/runs?event=push&branch=main&head_sha=${sha}`;
  const run = z.object({
    id: z.int().positive(),
    path: z.enum([
      ".github/workflows/ci.yml",
      ".github/workflows/ci.yml@main",
      ".github/workflows/ci.yml@refs/heads/main",
    ]),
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
      throw new CiDiagnostic(`invalid or ambiguous push CI listing for ${sha}`);
    }
    const current = result.data.workflow_runs[0];
    if (current?.status === "completed") {
      if (current.conclusion === "success") return current.id;
      const conclusion = current.conclusion && CONCLUSIONS.has(current.conclusion) ? current.conclusion : "unknown";
      throw new CiDiagnostic(`CI run ${current.id} for ${sha} concluded ${conclusion}`);
    }
    await new Promise((resolve) => setTimeout(resolve, Math.min(POLL_MS, remaining())));
  }
  throw new CiDiagnostic(`timed out waiting for a successful main push CI run for ${sha}`);
}

if (import.meta.main) {
  try {
    const id = await waitForCi(process.env.GITHUB_REPOSITORY ?? "", process.env.GITHUB_SHA ?? "");
    console.log(`deploy-public: CI run ${id} succeeded`);
  } catch (error) {
    console.error(`deploy-public: ${error instanceof CiDiagnostic ? error.message : "CI check failed"}`);
    process.exitCode = 1;
  }
}
