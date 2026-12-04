import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { RunCommand } from "../src/lighthouse-reference-build.ts";
import { buildReference, referenceWorktree, removeReference, runCommand } from "../src/lighthouse-reference-build.ts";
import { sealedDigest } from "../src/lighthouse-telemetry.ts";

/** Git with no user or system config and a synthetic identity, so the machine's settings change nothing. */
function gitEnv(home: string): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH ?? "",
    HOME: home,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "synthetic",
    GIT_AUTHOR_EMAIL: ["synthetic", "example.com"].join("@"),
    GIT_COMMITTER_NAME: "synthetic",
    GIT_COMMITTER_EMAIL: ["synthetic", "example.com"].join("@"),
  };
}

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});
function scratch(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

/**
 * An origin with main at `merged` and `tip`, and a pushed branch whose commit `unmerged` never reached main: the case
 * of a pull request that names a fetchable commit outside main's history. `clone` makes a checkout of it, shallow
 * (depth 1, as actions/checkout makes one) or whole.
 */
function origin() {
  const home = scratch("cj-ref-home-");
  const env = gitEnv(home);
  const git = (cwd: string, ...args: string[]): string => {
    const result = spawnSync("git", args, { cwd, encoding: "utf8", env });
    if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
    return result.stdout.trim();
  };
  const bare = scratch("cj-ref-origin-");
  git(bare, "init", "-q", "--bare", "-b", "main");
  const seed = scratch("cj-ref-seed-");
  git(seed, "init", "-q", "-b", "main");
  git(seed, "remote", "add", "origin", bare);
  const commit = (file: string, message: string): string => {
    writeFileSync(join(seed, file), `${message}\n`);
    git(seed, "add", "--", file);
    git(seed, "commit", "-q", "-m", message);
    return git(seed, "rev-parse", "HEAD");
  };
  const merged = commit("a.txt", "merged");
  git(seed, "push", "-q", "origin", "main");
  git(seed, "checkout", "-q", "-b", "feature");
  const unmerged = commit("b.txt", "unmerged");
  git(seed, "push", "-q", "origin", "feature");
  git(seed, "checkout", "-q", "main");
  const tip = commit("c.txt", "tip");
  git(seed, "push", "-q", "origin", "main");
  const clone = (shallow: boolean): string => {
    const dir = join(scratch("cj-ref-checkout-"), "repo");
    git(tmpdir(), "clone", "-q", ...(shallow ? ["--depth", "1"] : []), `file://${bare}`, dir);
    return dir;
  };
  return { env, git, merged, unmerged, tip, clone };
}

type Build = "robots" | "fails" | "private file" | "canary";

/**
 * Runs git for real, with the scratch environment, and stands in for Bun: install succeeds, and the build writes a
 * site as `build` says. Every call is recorded.
 */
function runner(env: NodeJS.ProcessEnv, build: Build = "robots") {
  const calls: string[] = [];
  const run: RunCommand = async (command, args, cwd) => {
    calls.push([command, ...args].join(" "));
    if (command === "git") {
      const result = spawnSync("git", [...args], { cwd, encoding: "utf8", env });
      return { status: result.status, output: `${result.stdout}${result.stderr}` };
    }
    if (args.join(" ") === "install --frozen-lockfile --ignore-scripts") return { status: 0, output: "" };
    if (args.join(" ") !== "run build") return { status: 127, output: "unexpected command" };
    if (build === "fails") return { status: 1, output: "build failed" };
    const site = join(cwd, "apps", "web", "dist", "client");
    mkdirSync(site, { recursive: true });
    writeFileSync(join(site, "robots.txt"), build === "canary" ? "User-agent: *\n# CJ-CANARY-1\n" : "User-agent: *\n");
    if (build === "private file") writeFileSync(join(site, ".private-export.json"), "{}\n");
    return { status: 0, output: "" };
  };
  return { run, calls };
}

describe("buildReference: only a commit in main's history is built, and nothing it refuses is ever served", () => {
  const o = origin();

  it("refuses anything but a full commit id before it runs a command", async () => {
    for (const commit of [
      "main",
      o.merged.slice(0, 12),
      `${o.merged}0`,
      o.merged.toUpperCase(),
      "--upload-pack=x",
      "$(touch pwned)",
      `${o.merged}\n--upload-pack=x`,
      "",
    ]) {
      const { run, calls } = runner(o.env);
      const result = await buildReference({ commit, repo: o.clone(false), work: scratch("cj-ref-work-"), run });
      expect(result).toMatchObject({ ok: false, stage: "commit" });
      expect(calls).toEqual([]);
    }
  });

  it("refuses a commit outside main's history though origin serves it (an unmerged branch), and never fetches it", async () => {
    for (const shallow of [false, true]) {
      const { run, calls } = runner(o.env);
      const work = scratch("cj-ref-work-");
      const result = await buildReference({ commit: o.unmerged, repo: o.clone(shallow), work, run });
      expect(result).toMatchObject({ ok: false, stage: "ancestry", commit: o.unmerged });
      expect(calls.some((call) => /\bworktree\b|^bun /.test(call))).toBe(false);
      // Only main is fetched; the commit is named to merge-base alone.
      expect(calls.filter((call) => call.includes(o.unmerged))).toEqual([
        `git merge-base --is-ancestor ${o.unmerged} refs/remotes/origin/main`,
      ]);
      // No worktree and no sealed copy: only the commands' log.
      expect(readdirSync(work)).toEqual(["reference-build.log"]);
    }
  });

  it("refuses a commit no one has", async () => {
    const { run } = runner(o.env);
    const commit = "0123456789abcdef0123456789abcdef01234567";
    const result = await buildReference({ commit, repo: o.clone(false), work: scratch("cj-ref-work-"), run });
    expect(result).toMatchObject({ ok: false, stage: "ancestry" });
  });

  it("builds a commit in main's history in its own worktree, from a shallow checkout too, then seals and scans it", async () => {
    for (const shallow of [false, true]) {
      const { run, calls } = runner(o.env);
      const repo = o.clone(shallow);
      const work = scratch("cj-ref-work-");
      const result = await buildReference({ commit: o.merged, repo, work, run });
      if (!result.ok) throw new Error(`${result.stage}: ${result.problem}`);
      expect(calls).toEqual([
        "git rev-parse --is-shallow-repository",
        `git fetch --quiet --no-tags${shallow ? " --unshallow" : ""} origin +refs/heads/main:refs/remotes/origin/main`,
        `git merge-base --is-ancestor ${o.merged} refs/remotes/origin/main`,
        `git worktree add --quiet --detach ${join(work, "reference")} ${o.merged}`,
        "bun install --frozen-lockfile --ignore-scripts",
        "bun run build",
      ]);
      expect(o.git(join(work, "reference"), "rev-parse", "HEAD")).toBe(o.merged);
      // What is served is the sealed copy, outside the worktree, and its digest is that copy's manifest's.
      expect(result.siteDir.startsWith(join(work, "reference"))).toBe(false);
      expect(readdirSync(result.siteDir)).toEqual(["robots.txt"]);
      expect(result.digest).toBe(await sealedDigest(join(work, "reference", "apps", "web", "dist", "client"), work));
      expect(result.digest).toMatch(/^[0-9a-f]{64}$/);
      await removeReference(repo, work, run);
    }
  });

  it("reports a build that fails at its stage and never throws", async () => {
    const { run } = runner(o.env, "fails");
    const result = await buildReference({ commit: o.merged, repo: o.clone(false), work: scratch("cj-ref-work-"), run });
    expect(result).toMatchObject({ ok: false, stage: "build" });
    expect(result.ok ? "" : result.problem).toContain("exit status 1");
  });

  it("never serves a build the seal refuses (a stray private file), and names the rule, not the file", async () => {
    const { run } = runner(o.env, "private file");
    const work = scratch("cj-ref-work-");
    const result = await buildReference({ commit: o.merged, repo: o.clone(false), work, run });
    expect(result).toMatchObject({ ok: false, stage: "seal" });
    const problem = result.ok ? "" : result.problem;
    expect(problem).toContain("no-matching-row");
    expect(problem).not.toContain("private-export");
    expect(readdirSync(work).filter((name) => name.startsWith("cj-sealed-"))).toEqual([]);
  });

  it("never serves a build the privacy scan flags", async () => {
    const { run } = runner(o.env, "canary");
    const result = await buildReference({ commit: o.merged, repo: o.clone(false), work: scratch("cj-ref-work-"), run });
    expect(result).toMatchObject({ ok: false, stage: "scan" });
    expect(result.ok ? "" : result.problem).toContain("canary");
  });

  it("reports a command or check that throws at its stage, and never throws itself", async () => {
    const { run: real } = runner(o.env);
    const run: RunCommand = async (command, args, cwd, options) => {
      if (command === "bun") throw new Error("spawn bun ENOENT");
      return real(command, args, cwd, options);
    };
    const result = await buildReference({ commit: o.merged, repo: o.clone(false), work: scratch("cj-ref-work-"), run });
    expect(result).toMatchObject({ ok: false, stage: "install" });
    const sealThrows = await buildReference({
      commit: o.merged,
      repo: o.clone(false),
      work: scratch("cj-ref-work-"),
      run: runner(o.env).run,
      seal: async () => {
        throw new Error("EMFILE");
      },
    });
    expect(sealThrows).toMatchObject({ ok: false, stage: "seal" });
  });

  it("stops before the next stage once the gate is interrupted", async () => {
    const stop = new AbortController();
    const { run: real, calls } = runner(o.env);
    const run: RunCommand = async (command, args, cwd, options) => {
      const result = await real(command, args, cwd, options);
      if (args[0] === "merge-base") stop.abort();
      return result;
    };
    const result = await buildReference({
      commit: o.merged,
      repo: o.clone(false),
      work: scratch("cj-ref-work-"),
      run,
      signal: stop.signal,
    });
    expect(result).toMatchObject({ ok: false, stage: "worktree" });
    expect(calls.some((call) => call.includes("worktree"))).toBe(false);
  });

  it("removeReference takes the worktree away by its exact path, and runs nothing when there is none", async () => {
    const { run, calls } = runner(o.env);
    const repo = o.clone(false);
    const work = scratch("cj-ref-work-");
    await removeReference(repo, work, run);
    expect(calls).toEqual([]);
    const result = await buildReference({ commit: o.merged, repo, work, run });
    expect(result.ok).toBe(true);
    calls.length = 0;
    await removeReference(repo, work, run);
    expect(calls).toEqual([`git worktree remove --force ${referenceWorktree(work)}`]);
    expect(existsSync(referenceWorktree(work))).toBe(false);
    expect(o.git(repo, "worktree", "list", "--porcelain")).not.toContain(referenceWorktree(work));
  });

  it("removeReference leaves every other worktree's registration alone, a stale one included (no prune)", async () => {
    const { run, calls } = runner(o.env);
    const repo = o.clone(false);
    // Another worktree whose folder is gone: `git worktree prune` would drop its registration.
    const other = join(scratch("cj-ref-other-"), "elsewhere");
    o.git(repo, "worktree", "add", "--quiet", "--detach", other, o.merged);
    rmSync(other, { recursive: true, force: true });
    const work = scratch("cj-ref-work-");
    expect((await buildReference({ commit: o.merged, repo, work, run })).ok).toBe(true);
    await removeReference(repo, work, run);
    expect(calls.some((call) => /\bprune\b/.test(call))).toBe(false);
    const listed = o.git(repo, "worktree", "list", "--porcelain");
    expect(listed).toContain(other);
    expect(listed).not.toContain(referenceWorktree(work));
  });
});

/** Whether a process with this id still exists (a zombie counts until it is reaped). */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
}

/** The id `sh` printed for the process it left running, from the command's output. */
function leftPid(output: string): number {
  const pid = Number(/^(\d+)$/m.exec(output)?.[1]);
  if (!Number.isInteger(pid) || pid <= 0) throw new Error(`no process id in ${JSON.stringify(output)}`);
  return pid;
}

describe("runCommand: each command runs in a process group of its own, and nothing of it outlives the call", () => {
  const cwd = tmpdir();

  it("ends the whole group when the time runs out, a descendant holding its output open included, before it returns", async () => {
    // The background sleep keeps the output pipe open after its shell is gone (security r2, P2).
    const result = await runCommand("sh", ["-c", "sleep 30 & echo $!; wait"], cwd, { timeoutMs: 300, graceMs: 1_000 });
    expect(result.status).toBeNull();
    expect(result.output).toContain("stopped after 0.3 s");
    expect(alive(leftPid(result.output))).toBe(false);
  });

  it("ends the whole group when the gate is interrupted, before it returns", async () => {
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 200);
    const result = await runCommand("sh", ["-c", "sleep 30 & echo $!; wait"], cwd, {
      timeoutMs: 60_000,
      graceMs: 1_000,
      signal: stop.signal,
    });
    expect(result.status).toBeNull();
    expect(alive(leftPid(result.output))).toBe(false);
  });

  it("ends what a finished command left running in its group before it returns", async () => {
    const result = await runCommand("sh", ["-c", "sleep 30 & echo $!"], cwd, { timeoutMs: 60_000, graceMs: 1_000 });
    expect(result.status).toBe(0);
    expect(alive(leftPid(result.output))).toBe(false);
  });

  it("returns a command's exit status and output, and a command that cannot start as no status", async () => {
    const done = await runCommand("sh", ["-c", "echo out; echo err >&2; exit 3"], cwd, { timeoutMs: 60_000 });
    expect(done.status).toBe(3);
    // Two pipes: the order between them is not kept.
    expect(done.output.split("\n").filter(Boolean).sort()).toEqual(["err", "out"]);
    expect((await runCommand(join(cwd, "cj-no-such-command"), [], cwd, { timeoutMs: 60_000 })).status).toBeNull();
  });
});
