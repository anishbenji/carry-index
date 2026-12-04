import { appendFileSync, existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { Readable } from "node:stream";
import { scanBundle } from "../../deploy/src/canary.ts";
import type { Problem } from "../../deploy/src/problems.ts";
import type { SealResult } from "../../deploy/src/seal.ts";
import { seal as sealSite } from "../../deploy/src/seal.ts";
import { PUBLIC_SITE } from "../../deploy/src/workers.ts";
import { manifestDigest } from "./lighthouse-telemetry.ts";
import type { GroupProcess } from "./process-group.ts";
import { spawnGroup } from "./process-group.ts";

/**
 * The reference release measured after the Lighthouse gate, for the verdicts that never gate (`lighthouse-telemetry.ts`),
 * built by `cli/lighthouse-reference.ts` in a step of its own after the gate's, on the same runner (#81, security r1
 * and r2). In order, each stage stopping the build when it fails:
 *
 * 1. commit: the id `lighthouse-reference.json` names must be a full lowercase commit id, so it can be no option or
 *    ref name.
 * 2. fetch: main is fetched from origin into `refs/remotes/origin/main` (the whole of its history, so a shallow
 *    checkout is deepened first). The commit itself is never fetched by its id.
 * 3. ancestry: the commit must be in main's history (`git merge-base --is-ancestor`): merged code only, never a
 *    commit a pull request names that only a branch holds.
 * 4. worktree: it is checked out, detached, in a worktree of its own inside the gate's temp folder.
 * 5. install and build: its own lockfile, frozen and with no package scripts, then its own build.
 * 6. seal and scan: the deploy gate's seal copies its built site by the allow-list into a fresh folder, and the
 *    privacy scan (check 2) reads that copy; only the copy is ever served, and only when both passed.
 *
 * Nothing here throws: any failure, an unexpected one included, is returned with its stage, for the telemetry, and a
 * reference that was not built is only ever a verdict not computed. Problems name a stage, an exit status or a seal or
 * scan rule, never a file path. Command output goes to `reference-build.log` in the temp folder. Each command runs in a
 * process group of its own, and nothing it started outlives it (`runCommand`).
 */

export type ReferenceStage = "commit" | "fetch" | "ancestry" | "worktree" | "install" | "build" | "seal" | "scan";

export interface CommandResult {
  /** The exit status, or null when the command did not exit by itself (it could not start, or was stopped). */
  status: number | null;
  output: string;
}

/** Runs one command to its end in `cwd`; never rejects for the command's own failure. */
export type RunCommand = (
  command: string,
  args: readonly string[],
  cwd: string,
  options: { timeoutMs: number; signal?: AbortSignal; graceMs?: number },
) => Promise<CommandResult>;

export type ReferenceBuild =
  | { ok: true; commit: string; siteDir: string; digest: string }
  | { ok: false; commit: string; stage: ReferenceStage; problem: string };

export interface ReferenceBuildOptions {
  commit: string;
  /** The checkout the gate runs in: its `origin` and its Git store. */
  repo: string;
  /** The gate's temp folder: the worktree, the sealed copy and the log go here. */
  work: string;
  /** Aborted when the gate is interrupted: the build stops before its next stage. */
  signal?: AbortSignal;
  run?: RunCommand;
  seal?: (siteDir: string, parent: string) => Promise<SealResult>;
  scan?: (siteDir: string) => Promise<Problem[]>;
}

const FETCH_MS = 2 * 60_000;
const GIT_MS = 60_000;
const INSTALL_MS = 3 * 60_000;
const BUILD_MS = 3 * 60_000;
/** How long a stopped command's process group has to end before what is left of it is killed. */
const GRACE_MS = 5_000;
/** How long to wait for a group that was killed to be gone, and then for its output to close. */
const GONE_MS = 2_000;
/** The most of a command's output kept in memory, from its end. */
const OUTPUT_CHARS = 64 * 1024;
const MAIN = "refs/remotes/origin/main";

/** The worktree's folder in the gate's temp folder. */
export function referenceWorktree(work: string): string {
  return join(work, "reference");
}

/**
 * Spawns the command with this process's environment as the leader of a process group of its own, output kept to its
 * last `OUTPUT_CHARS`. However it ends (by itself, at `timeoutMs` or when `signal` aborts), the whole group gets
 * SIGTERM, and SIGKILL `graceMs` later, before this returns: a build's own subprocesses never run on beside the
 * measurement or write after it (security r2, P2). Returns only once the group is gone, or `GONE_MS` after SIGKILL.
 */
export const runCommand: RunCommand = async (command, args, cwd, { timeoutMs, signal, graceMs = GRACE_MS }) => {
  let output = "";
  const keep = (chunk: Buffer): void => {
    output = `${output}${chunk.toString("utf8")}`.slice(-OUTPUT_CHARS);
  };
  let group: GroupProcess;
  try {
    group = spawnGroup(command, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    return { status: null, output: error instanceof Error ? error.message : "the command could not start" };
  }
  const streams = [group.stdout, group.stderr].filter((stream): stream is Readable => stream !== null);
  for (const stream of streams) stream.on("data", keep);
  const closed = Promise.all(
    streams.map((stream) => new Promise<void>((resolve) => stream.once("close", () => resolve()))),
  );
  let stopped: string | undefined;
  let wake = (): void => {};
  const stop = new Promise<void>((resolve) => {
    wake = resolve;
  });
  const timer = setTimeout(() => {
    stopped ??= `(stopped after ${timeoutMs / 1000} s)`;
    wake();
  }, timeoutMs);
  const abort = (): void => {
    stopped ??= "(stopped)";
    wake();
  };
  if (signal?.aborted) abort();
  else signal?.addEventListener("abort", abort, { once: true });
  let status: number | null = null;
  try {
    const ended = await Promise.race([
      group.exited.then(
        (code) => ({ code }),
        (error: unknown) => ({ error }),
      ),
      stop.then(() => undefined),
    ]);
    if (ended !== undefined && "error" in ended) {
      output = `${output}\n${ended.error instanceof Error ? ended.error.message : "the command could not start"}`;
    } else if (ended !== undefined && typeof ended.code === "number" && stopped === undefined) {
      status = ended.code;
    }
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
  // A shell's background jobs ignore SIGINT; SIGTERM reaches them, and anything that ignores it gets SIGKILL.
  group.interrupt("SIGTERM");
  if (!(await group.settle(graceMs))) await group.settle(GONE_MS);
  await Promise.race([closed, new Promise((resolve) => setTimeout(resolve, GONE_MS))]);
  for (const stream of streams) stream.destroy();
  return { status, output: stopped === undefined ? output : `${output}\n${stopped}`.slice(-OUTPUT_CHARS) };
};

function rules(problems: readonly Problem[]): string {
  return [...new Set(problems.map((problem) => problem.rule))].sort((a, b) => a.localeCompare(b)).join(", ");
}

export async function buildReference(options: ReferenceBuildOptions): Promise<ReferenceBuild> {
  const { commit, repo, work, signal } = options;
  const run = options.run ?? runCommand;
  const seal = options.seal ?? ((siteDir: string, parent: string) => sealSite(siteDir, PUBLIC_SITE, { parent }));
  const scan = options.scan ?? ((siteDir: string) => scanBundle(siteDir));
  const log = join(work, "reference-build.log");
  let stage: ReferenceStage = "commit";
  const refused = (problem: string): ReferenceBuild => ({ ok: false, commit, stage, problem });
  const command = async (
    name: string,
    args: readonly string[],
    cwd: string,
    timeoutMs: number,
  ): Promise<CommandResult> => {
    const result = await run(name, args, cwd, { timeoutMs, ...(signal === undefined ? {} : { signal }) });
    try {
      appendFileSync(log, `$ ${name} ${args.join(" ")}\n${result.output}\n(exit status ${result.status})\n`);
    } catch {
      // The log is for a person reading the kept temp folder; the build does not depend on it.
    }
    return result;
  };
  const failed = (result: CommandResult, what: string): ReferenceBuild =>
    refused(`${what} ${result.status === null ? "did not finish" : `ended with exit status ${result.status}`}`);
  try {
    if (!/^[0-9a-f]{40}$/.test(commit)) return refused("the reference file does not name a full commit id");

    stage = "fetch";
    if (signal?.aborted) return refused("stopped");
    const shallow = await command("git", ["rev-parse", "--is-shallow-repository"], repo, GIT_MS);
    if (shallow.status !== 0) return failed(shallow, "git rev-parse");
    const fetch = await command(
      "git",
      [
        "fetch",
        "--quiet",
        "--no-tags",
        ...(shallow.output.trim() === "true" ? ["--unshallow"] : []),
        "origin",
        `+refs/heads/main:${MAIN}`,
      ],
      repo,
      FETCH_MS,
    );
    if (fetch.status !== 0) return failed(fetch, "fetching main");

    stage = "ancestry";
    if (signal?.aborted) return refused("stopped");
    const ancestry = await command("git", ["merge-base", "--is-ancestor", commit, MAIN], repo, GIT_MS);
    if (ancestry.status === 1) return refused("the commit is not in main's history");
    if (ancestry.status !== 0) return refused("the commit is not one in main's history");

    stage = "worktree";
    if (signal?.aborted) return refused("stopped");
    const tree = referenceWorktree(work);
    const added = await command("git", ["worktree", "add", "--quiet", "--detach", tree, commit], repo, GIT_MS);
    if (added.status !== 0) return failed(added, "git worktree add");

    stage = "install";
    if (signal?.aborted) return refused("stopped");
    const install = await command("bun", ["install", "--frozen-lockfile", "--ignore-scripts"], tree, INSTALL_MS);
    if (install.status !== 0) return failed(install, "bun install");

    stage = "build";
    if (signal?.aborted) return refused("stopped");
    const build = await command("bun", ["run", "build"], tree, BUILD_MS);
    if (build.status !== 0) return failed(build, "bun run build");

    stage = "seal";
    if (signal?.aborted) return refused("stopped");
    const sealed = await seal(join(tree, "apps", "web", "dist", "client"), work);
    if (!sealed.ok) {
      return refused(`the seal refused ${sealed.problems.length} file(s) (${rules(sealed.problems)})`);
    }

    stage = "scan";
    const problems = await scan(sealed.bundle.siteDir);
    if (problems.length > 0) {
      rmSync(sealed.bundle.dir, { recursive: true, force: true });
      return refused(`the privacy scan found ${problems.length} problem(s) (${rules(problems)})`);
    }
    return { ok: true, commit, siteDir: sealed.bundle.siteDir, digest: manifestDigest(sealed.bundle.manifest) };
  } catch (error) {
    return refused(`${stage} failed: ${error instanceof Error ? error.name : "unknown error"}`);
  }
}

/**
 * Takes the reference worktree away by its exact path, its registration in the checkout with it, when there is one.
 * Never a repository-wide `git worktree prune`, which would drop the registration of any other worktree whose folder
 * is out of reach (security r2, P2). Never throws: it runs while the step finishes, whatever happened before.
 */
export async function removeReference(repo: string, work: string, run: RunCommand = runCommand): Promise<void> {
  const tree = referenceWorktree(work);
  if (!existsSync(tree)) return;
  try {
    await run("git", ["worktree", "remove", "--force", tree], repo, { timeoutMs: GIT_MS });
    rmSync(tree, { recursive: true, force: true });
  } catch {
    // The folder is in a temp folder; its registration, if `git worktree remove` failed, names only that path.
  }
}
