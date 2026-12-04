import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "yaml";

/** One line of the pre-push hook's standard input. */
export interface PushedRef {
  localRef: string;
  localSha: string;
  remoteRef: string;
  remoteSha: string;
}

const ZERO = /^0+$/;
const SHA = /^[0-9a-f]{40}([0-9a-f]{24})?$/;

/** Reads the lines git gives a pre-push hook; a malformed line throws, so the push is refused rather than half-checked. */
export function parsePushInput(text: string): PushedRef[] {
  const refs: PushedRef[] = [];
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    const fields = line.split(" ");
    const [localRef, localSha, remoteRef, remoteSha] = fields;
    if (
      fields.length !== 4 ||
      !localRef ||
      !remoteRef ||
      !localSha ||
      !remoteSha ||
      !SHA.test(localSha) ||
      !SHA.test(remoteSha)
    ) {
      throw new Error(`pre-push: unexpected input line from git: ${JSON.stringify(line)}`);
    }
    refs.push({ localRef, localSha, remoteRef, remoteSha });
  }
  return refs;
}

/** A pushed ref that deletes the remote branch or tag adds nothing to check. */
export const isDeletion = (ref: PushedRef): boolean => ZERO.test(ref.localSha);

/**
 * The local-only folders and files AGENTS.md keeps out of the public repo ("The privacy wall"). Matched from the
 * repository root and without regard to case, since macOS file systems ignore case.
 */
const LOCAL_ONLY = [/^handoffs\//i, /^research\//i, /^design\//i, /^reports\//i, /^_backup-[^/]*\//i];
const LOCAL_ONLY_FILES = new Set(["data/my-bags.yaml", "data/my-notes.yaml"]);

/** The local-only folder or file a path falls under (`handoffs/`, `data/my-bags.yaml`), or undefined. */
export function localOnlyRoot(path: string): string | undefined {
  if (LOCAL_ONLY_FILES.has(path.toLowerCase())) return path.toLowerCase();
  for (const pattern of LOCAL_ONLY) {
    const hit = pattern.exec(path);
    if (hit) return hit[0];
  }
  return undefined;
}

/** The CI step whose code the hook runs unchanged, so the hook and CI read addresses by one rule. */
export const EMAIL_STEP = "No email addresses in tracked files";

/** The `run:` script of CI's email step, read from the text of ci.yml. Throws if the step is missing. */
export function emailStepScript(ciYaml: string): string {
  const workflow = parse(ciYaml) as { jobs?: Record<string, { steps?: { name?: string; run?: string }[] }> };
  const step = workflow.jobs?.["secret-scan"]?.steps?.find((s) => s.name === EMAIL_STEP);
  if (typeof step?.run !== "string" || step.run.trim() === "") {
    throw new Error(`pre-push: ci.yml has no "${EMAIL_STEP}" step in the secret-scan job`);
  }
  return step.run;
}

/** The gitleaks version CI pins (`GITLEAKS_VERSION` in ci.yml), or undefined. */
export function pinnedGitleaksVersion(ciYaml: string): string | undefined {
  return /^\s*GITLEAKS_VERSION:\s*["']?([0-9][0-9.]*)["']?\s*$/m.exec(ciYaml)?.[1];
}

/** gitleaks' history options in CI, without `--all`: the hook passes the pushed range instead. */
const LOG_OPTS = ["--full-history", "--diff-filter=uxdb", "--text", "--diff-merges=first-parent"];

interface Run {
  status: number;
  stdout: string;
  stderr: string;
  missing: boolean;
}

/**
 * Git exports GIT_DIR and friends to hooks; a child git run in another worktree must not inherit them, or it would
 * read this worktree's index and HEAD.
 */
function cleanEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!key.startsWith("GIT_")) env[key] = value;
  }
  return { ...env, ...extra };
}

function run(command: string, args: readonly string[], cwd: string, env = cleanEnv()): Run {
  const result = spawnSync(command, args, { cwd, env, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  const missing = (result.error as NodeJS.ErrnoException | undefined)?.code === "ENOENT";
  return { status: result.status ?? -1, stdout: result.stdout ?? "", stderr: result.stderr ?? "", missing };
}

function git(root: string, ...args: string[]): string {
  const result = run("git", args, root);
  if (result.status !== 0) throw new Error(`pre-push: git ${args.join(" ")} failed: ${result.stderr.trim()}`);
  return result.stdout;
}

const gitOk = (root: string, ...args: string[]): boolean => run("git", args, root).status === 0;

/**
 * The commit the pushed commits are compared with: the remote's current commit when this checkout has it, else the
 * point where the pushed commit leaves the remote's default branch (a new branch). Undefined when there is neither.
 */
export function baseFor(root: string, remote: string, ref: PushedRef, commit: string): string | undefined {
  if (!ZERO.test(ref.remoteSha) && gitOk(root, "cat-file", "-e", `${ref.remoteSha}^{commit}`)) return ref.remoteSha;
  for (const candidate of [
    `refs/remotes/${remote}/HEAD`,
    `refs/remotes/${remote}/main`,
    "refs/remotes/origin/HEAD",
    "refs/remotes/origin/main",
  ]) {
    if (!gitOk(root, "rev-parse", "--verify", "--quiet", `${candidate}^{commit}`)) continue;
    const base = run("git", ["merge-base", commit, candidate], root);
    if (base.status === 0) return base.stdout.trim();
  }
  return undefined;
}

/** Each local-only path in the pushed tree or added by a pushed commit, as `<root> (<where>)`; never the full name. */
export function localOnlyHits(root: string, base: string, commit: string): string[] {
  const hits = new Set<string>();
  for (const path of git(root, "ls-tree", "-r", "-z", "--name-only", commit).split("\0")) {
    const hit = path && localOnlyRoot(path);
    if (hit) hits.add(`${hit} (in the pushed tree)`);
  }
  for (const sha of git(root, "rev-list", `${base}..${commit}`).split("\n").filter(Boolean)) {
    // Combined diffs for merges, as CI reads them; deletions are left out, since removing a local-only file is the fix.
    const out = git(
      root,
      "diff-tree",
      "--diff-merges=combined",
      "-r",
      "-z",
      "--no-renames",
      "--no-commit-id",
      "--root",
      "--name-only",
      "--diff-filter=d",
      sha,
    );
    for (const path of out.split("\0")) {
      const hit = path && localOnlyRoot(path);
      if (hit) hits.add(`${hit} (added by ${sha.slice(0, 12)})`);
    }
  }
  return [...hits].sort((a, b) => a.localeCompare(b));
}

/**
 * A file the scans run from (the gitleaks policy, ci.yml), taken from the base commit, as CI does on a pull request:
 * the pushed commits must not choose the scan that checks them, and the hook must not run a script only they hold.
 * Only when the base has no copy (the bootstrap) is the pushed commit's used. Undefined when neither has one.
 */
export function trustedFile(root: string, base: string, commit: string, path: string): string | undefined {
  const fromBase = run("git", ["show", `${base}:${path}`], root);
  if (fromBase.status === 0) {
    if (run("git", ["diff", "--quiet", base, commit, "--", path], root).status !== 0) {
      console.error(`pre-push: note: the pushed commits change ${path}; the scan uses the remote's copy, as CI does`);
    }
    return fromBase.stdout;
  }
  const fromCommit = run("git", ["show", `${commit}:${path}`], root);
  return fromCommit.status === 0 ? fromCommit.stdout : undefined;
}

function gitleaksScan(root: string, base: string, commit: string, label: string, work: string): string[] {
  const failures: string[] = [];
  for (const name of [".gitleaksignore", ".gitleaks.toml"]) {
    if (gitOk(root, "cat-file", "-e", `${commit}:${name}`))
      failures.push(`secret scan: ${name} is not allowed in this repository`);
  }
  const policy = trustedFile(root, base, commit, ".github/gitleaks.toml");
  if (policy === undefined) return [...failures, "secret scan: no .github/gitleaks.toml policy to scan with"];
  const policyPath = join(work, `${label}-policy.toml`);
  writeFileSync(policyPath, policy);

  const range = `${base}..${commit}`;
  const expected = git(root, "log", ...LOG_OPTS.filter((o) => o !== "--text"), "--no-patch", "--format=%H", range)
    .split("\n")
    .filter(Boolean).length;
  if (expected === 0) return failures;
  // CI's patch-read guard: an unreadable patch must stop the scan, not end in a clean result over part of the range.
  // The patch text is discarded, not buffered: a large push would otherwise overflow the buffer and refuse falsely.
  const read = spawnSync("git", ["log", ...LOG_OPTS, "-p", range], { cwd: root, env: cleanEnv(), stdio: "ignore" });
  if (read.status !== 0) {
    return [
      ...failures,
      "secret scan: the pushed commits' patches cannot be read in full; refusing an incomplete scan",
    ];
  }
  // An empty folder as the ignore path, so a local, untracked .gitleaksignore cannot quiet the scan.
  const ignoreDir = mkdtempSync(join(work, "ignore-"));
  const report = git(
    root,
    "rev-parse",
    "--path-format=absolute",
    "--git-path",
    `pre-push-gitleaks-${label}.json`,
  ).trim();
  const scan = run(
    "gitleaks",
    [
      "git",
      "--redact",
      "--no-banner",
      "--no-color",
      "--ignore-gitleaks-allow",
      "--config",
      policyPath,
      "--gitleaks-ignore-path",
      ignoreDir,
      `--log-opts=${[...LOG_OPTS, range].join(" ")}`,
      "--report-path",
      report,
      "--exit-code",
      "1",
      root,
    ],
    root,
  );
  const log = `${scan.stdout}${scan.stderr}`;
  const findings = /leaks found: (\d+)/.exec(log)?.[1];
  if (scan.status !== 0) {
    failures.push(
      `secret scan: gitleaks found ${findings ?? "an unknown number of"} finding(s) (exit ${scan.status}); redacted report: ${report}`,
    );
    return failures;
  }
  const scanned = /(\d+) commits scanned/.exec(log)?.[1];
  if (scanned !== String(expected)) {
    failures.push(
      `secret scan: gitleaks scanned ${scanned ?? "no"} commits, but the pushed range has ${expected}; refusing an incomplete scan`,
    );
  }
  return failures;
}

/**
 * Runs CI's email step, unchanged, as a pull request from `base` to `commit`: in a temporary worktree whose HEAD and
 * index are the pushed commit (nothing is checked out; the step reads blobs from the object store).
 */
function emailScan(root: string, base: string, commit: string, label: string, work: string): string[] {
  const ci = trustedFile(root, base, commit, ".github/workflows/ci.yml");
  if (ci === undefined) return ["email scan: no .github/workflows/ci.yml to read the scan from"];
  let script: string;
  try {
    script = emailStepScript(ci);
  } catch (error) {
    return [`email scan: ${(error as Error).message}`];
  }
  const scriptPath = join(work, `${label}-email.sh`);
  writeFileSync(scriptPath, script);
  const tree = join(work, `${label}-tree`);
  git(root, "worktree", "add", "--detach", "--no-checkout", tree, commit);
  try {
    git(tree, "read-tree", commit);
    // The shell GitHub uses for `shell: bash` steps.
    const scan = run(
      "bash",
      ["--noprofile", "--norc", "-eo", "pipefail", scriptPath],
      tree,
      cleanEnv({ EVENT_NAME: "pull_request", BASE_SHA: base }),
    );
    if (scan.status === 0) return [];
    // The step prints only counts and blob ids, never a path or an address, so its whole output is safe to show.
    const lines = `${scan.stdout}${scan.stderr}`.split("\n").filter((l) => l.trim() !== "");
    return [`email scan: CI's email step failed (exit ${scan.status})`, ...lines.map((l) => `  ${l.trim()}`)];
  } finally {
    run("git", ["worktree", "remove", "--force", tree], root);
  }
}

/** Every reason to refuse the push; empty when it may go ahead. */
export function checkPush(root: string, remote: string, refs: readonly PushedRef[]): string[] {
  const failures: string[] = [];
  const version = run("gitleaks", ["version"], root);
  if (version.missing || version.status !== 0) {
    return ["gitleaks is not installed, so the secret scan cannot run. Install it with: brew install gitleaks"];
  }
  const work = mkdtempSync(join(tmpdir(), "cj-pre-push-"));
  try {
    refs.forEach((ref, index) => {
      if (isDeletion(ref)) return;
      const where = `${ref.localRef} -> ${ref.remoteRef}`;
      const commit = run("git", ["rev-parse", "--verify", "--quiet", `${ref.localSha}^{commit}`], root);
      if (commit.status !== 0) {
        failures.push(`${where}: ${ref.localSha} is not a commit; the hook checks commits only`);
        return;
      }
      const sha = commit.stdout.trim();
      const base = baseFor(root, remote, ref, sha);
      if (base === undefined) {
        failures.push(`${where}: no remote commit to compare with; run git fetch ${remote} and push again`);
        return;
      }
      const label = String(index);
      const pinned = pinnedGitleaksVersion(run("git", ["show", `${sha}:.github/workflows/ci.yml`], root).stdout);
      const local = /(\d+(?:\.\d+)+)/.exec(version.stdout)?.[1];
      if (pinned && local && pinned !== local) {
        console.error(`pre-push: note: gitleaks ${local} is installed; CI pins ${pinned}`);
      }
      for (const hit of localOnlyHits(root, base, sha)) failures.push(`${where}: local-only path ${hit}`);
      for (const f of gitleaksScan(root, base, sha, label, work)) failures.push(`${where}: ${f}`);
      for (const f of emailScan(root, base, sha, label, work)) failures.push(`${where}: ${f}`);
    });
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  const wall = run("bun", ["run", "wall"], root);
  if (wall.missing) failures.push("bun is not on PATH, so bun run wall cannot run");
  else if (wall.status !== 0) {
    failures.push(`bun run wall failed (exit ${wall.status}):`);
    for (const line of `${wall.stdout}${wall.stderr}`.split("\n").filter(Boolean).slice(-20))
      failures.push(`  ${line}`);
  }
  return failures;
}
