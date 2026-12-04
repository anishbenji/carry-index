import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The line the installer knows its own launcher by, so it never overwrites a hook someone else wrote. */
export const LAUNCHER_MARKER = "carry-index pre-push launcher";

/** The folder in the Git folder every worktree shares where the installer pins a reviewed copy of the checks. */
export const PINNED_CHECKS = "carry-index-checks";

/** The checks' entry point; the launcher runs it at this path from origin/main or from the pinned copy. */
const SCRIPT = "packages/checks/src/cli/pre-push.ts";

/** What the launcher extracts from origin/main and the installer pins: the checks and their package.json. */
const CHECKS_PATHS = ["packages/checks/package.json", "packages/checks/src"];

/**
 * The pre-push hook `bun run hooks:install` writes into the Git folder every worktree shares. It is fixed and
 * branch-independent: it runs the privacy checks from origin's main branch (`refs/remotes/origin/main`), or, while
 * that has none, the copy the installer pinned from a reviewed main. The branch being pushed, any branch or working
 * tree checked out, and any other remote's branches (a fork fetched as a second remote, say) never choose the code or
 * policy that checks a push. It reads none of its arguments: Git passes the remote's name or URL, and a URL can hold
 * credentials. Replace refs are off for it and everything it runs.
 */
export const LAUNCHER = `#!/bin/sh
# ${LAUNCHER_MARKER}, written by bun run hooks:install (packages/checks/src/hooks.ts). It runs the
# privacy checks from origin/main, whatever remote the push goes to, or, while origin/main has none, the copy
# bun run hooks:install pinned in this Git folder from a reviewed main. It never runs a checkout's own copy.
# Never push with --no-verify.
set -u
# With replace refs, git would show the checks other objects than the ones the push sends.
export GIT_NO_REPLACE_OBJECTS=1
refuse() {
  echo "pre-push: $1; push refused, nothing was sent" >&2
  exit 1
}
command -v node > /dev/null 2>&1 || refuse "node is not on PATH, so the privacy checks cannot run"
top=$(git rev-parse --show-toplevel < /dev/null) || refuse "this is not a Git checkout"
cd "$top" || refuse "the checkout cannot be entered"
common=$(git rev-parse --path-format=absolute --git-common-dir < /dev/null) || refuse "the Git folder cannot be found"
main=$(git rev-parse --verify --quiet "refs/remotes/origin/main^{commit}" < /dev/null)
[ -n "$main" ] || refuse "no fetched origin/main to take the checks from; run git fetch origin and push again"
tmp=$(mktemp -d) || refuse "no temporary folder could be made"
trap 'rm -rf "$tmp"' EXIT
trap 'exit 1' HUP INT TERM
checks=${SCRIPT}
pinned=$common/${PINNED_CHECKS}
if git cat-file -e "$main:$checks" < /dev/null 2> /dev/null; then
  git archive --format=tar -o "$tmp/checks.tar" "$main" ${CHECKS_PATHS.join(" ")} < /dev/null &&
    tar -xf "$tmp/checks.tar" -C "$tmp" ||
    refuse "the privacy checks cannot be read from origin/main"
  program=$tmp/$checks
elif [ -f "$pinned/$checks" ]; then
  pin=$(cat "$pinned/commit" 2> /dev/null) || pin=
  case $pin in *[!0-9a-f]* | '') pin=unknown ;; esac
  echo "pre-push: note: origin/main has no privacy checks yet; the copy bun run hooks:install pinned runs (commit $(printf %.12s "$pin"))" >&2
  program=$pinned/$checks
else
  refuse "origin/main has no privacy checks and bun run hooks:install pinned none; run bun run hooks:install"
fi
# The checks' temporary files go in $tmp, which the EXIT trap removes however the checks end.
TMPDIR=$tmp node "$program" "$main"
exit $?
`;

export interface InstallOptions {
  /** Where notes go; the CLI prints them. */
  log?: ((line: string) => void) | undefined;
  /** The environment git runs with. */
  env?: NodeJS.ProcessEnv | undefined;
  /** Pin the checks from the local main branch, which origin/main does not have yet. */
  fromLocalMain?: boolean | undefined;
}

/** The CLI's one option, `--from-local-main`. */
export function parseInstallArgs(args: readonly string[]): { fromLocalMain?: boolean } {
  const options: { fromLocalMain?: boolean } = {};
  for (const arg of args) {
    if (arg === "--from-local-main") options.fromLocalMain = true;
    else throw new Error(`hooks:install: unknown option ${JSON.stringify(arg)}; it takes only --from-local-main`);
  }
  return options;
}

const short = (sha: string): string => sha.slice(0, 12);

/** Text as it is safe to print: control and format characters shown as code points. */
const printable = (text: string): string =>
  text.replace(/[\p{Cc}\p{Cf}]/gu, (c) => `\\u{${(c.codePointAt(0) ?? 0).toString(16)}}`);

const realOrSelf = (path: string): string => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};

/** git run for the installer, with replace refs off, from `cwd`. */
function gitIn(env: NodeJS.ProcessEnv) {
  const gitEnv = { ...env, GIT_NO_REPLACE_OBJECTS: "1" };
  const git = (cwd: string, ...args: string[]) => spawnSync("git", args, { cwd, env: gitEnv, encoding: "utf8" });
  const out = (cwd: string, ...args: string[]): string => {
    const result = git(cwd, ...args);
    if (result.status !== 0) throw new Error(`hooks:install: git ${args.join(" ")} failed: ${result.stderr.trim()}`);
    return result.stdout.trim();
  };
  return { git, out };
}

/** The clone's Git folder, the launcher's path in it, and every worktree of the clone that is on disk. */
function layout(checkout: string, env: NodeJS.ProcessEnv) {
  const { out } = gitIn(env);
  const common = out(checkout, "rev-parse", "--path-format=absolute", "--git-common-dir");
  // NUL-separated, so a worktree path that holds a newline stays whole.
  const worktrees = out(checkout, "worktree", "list", "--porcelain", "-z")
    .split("\0")
    .filter((line) => line.startsWith("worktree "))
    .map((line) => line.slice("worktree ".length))
    .filter((path) => existsSync(path));
  return { common, target: join(common, "hooks", "pre-push"), worktrees };
}

/**
 * Checks that Git runs the launcher as the pre-push hook in every worktree of the clone holding `checkout`: the path
 * `git rev-parse --git-path hooks/pre-push` gives (which follows core.hooksPath from any config) is the launcher's,
 * and the file there is the launcher, executable. Throws otherwise.
 */
export function verifyHook(checkout: string, env: NodeJS.ProcessEnv = process.env): void {
  const { out } = gitIn(env);
  const { target, worktrees } = layout(checkout, env);
  for (const worktree of worktrees) {
    const hook = out(worktree, "rev-parse", "--path-format=absolute", "--git-path", "hooks/pre-push");
    if (realOrSelf(hook) !== realOrSelf(target)) {
      throw new Error(
        `hooks:install: Git runs ${printable(hook)} as the pre-push hook in ${printable(worktree)}, not the launcher at ${target}`,
      );
    }
  }
  const executable = existsSync(target) && (statSync(target).mode & 0o111) !== 0;
  if (!executable || readFileSync(target, "utf8") !== LAUNCHER) {
    throw new Error(`hooks:install: ${target} is not the launcher, or not executable`);
  }
}

/**
 * Writes the launcher to `<git common dir>/hooks/pre-push` for the repository holding `checkout` and pins a reviewed
 * copy of the checks beside it: origin/main's, or, only with `fromLocalMain`, the local main branch's. It edits no
 * Git config and moves no hook: when any `core.hooksPath` is set (in any worktree, from any config file, included
 * ones too) or a pre-push hook that is not this launcher is there, it refuses, says what to remove, and changes
 * nothing. It writes the launcher by an atomic rename, then checks that Git runs it in every worktree.
 */
export function installHook(
  checkout: string,
  { log = () => {}, env = process.env, fromLocalMain = false }: InstallOptions = {},
): void {
  const { git, out } = gitIn(env);
  const { common, target, worktrees } = layout(checkout, env);

  // Find every problem first: nothing changes until there is none.
  const problems = new Set<string>();
  for (const worktree of [checkout, ...worktrees]) {
    const set = git(worktree, "config", "--show-origin", "--get-all", "core.hooksPath");
    // Exit 1 is "not set"; any other failure leaves the setting unknown, which is not "not set".
    if (set.status !== 0 && set.status !== 1) {
      problems.add(
        `cannot read the Git config in ${printable(worktree)} (git config exit ${set.status ?? -1}); fix it`,
      );
      continue;
    }
    // A stale registration reads no config of this clone and fails only after the write, so check it first.
    const owner = git(worktree, "rev-parse", "--path-format=absolute", "--git-common-dir");
    if (owner.status !== 0 || realOrSelf(owner.stdout.replace(/\n$/, "")) !== realOrSelf(common)) {
      problems.add(
        `the worktree at ${printable(worktree)} is registered in this clone, but Git there does not use this clone's Git folder; repair it (git worktree repair) or drop its registration (git worktree prune)`,
      );
      continue;
    }
    // git prints the repository's own config files relative to where it runs; name every file absolutely.
    const origin = (raw: string) => {
      const file = raw.startsWith("file:") ? realOrSelf(resolve(worktree, raw.slice("file:".length))) : undefined;
      return { file, by: printable(file === undefined ? raw : `file:${file}`) };
    };
    for (const line of set.stdout.split("\n").filter((l) => l !== "")) {
      const tab = line.indexOf("\t");
      const { file, by } = origin(line.slice(0, tab));
      const local = file === realOrSelf(join(common, "config"));
      problems.add(
        `core.hooksPath is set to ${printable(line.slice(tab + 1))} by ${by}; remove it${local ? " (in this clone's own config: git config --unset-all core.hooksPath)" : ""}`,
      );
    }
    // An onbranch include applies only on its branch, so no check run now can see what it sets on another one.
    const branchy = git(worktree, "config", "--show-origin", "--get-regexp", "^includeif\\.onbranch:");
    if (branchy.status !== 0 && branchy.status !== 1)
      problems.add(`cannot read the Git config in ${printable(worktree)}`);
    for (const line of branchy.stdout.split("\n").filter((l) => l !== "")) {
      const tab = line.indexOf("\t");
      const key = line.slice(tab + 1).split(" ")[0] ?? "";
      problems.add(
        `a branch-conditional include (${printable(key)}) is set by ${origin(line.slice(0, tab)).by}; remove it, as on its branch it could set core.hooksPath`,
      );
    }
  }
  // lstat, not exists: a symbolic link whose target is missing is still someone's hook setup.
  const existing = lstatSync(target, { throwIfNoEntry: false });
  if (existing?.isSymbolicLink()) {
    problems.add(`the pre-push hook at ${target} is a symbolic link; move it out of that folder`);
  } else if (
    existing !== undefined &&
    (!existing.isFile() || !readFileSync(target, "utf8").includes(LAUNCHER_MARKER))
  ) {
    problems.add(`a pre-push hook that is not this launcher is at ${target}; move it out of that folder`);
  }
  if (problems.size > 0) {
    throw new Error(
      `hooks:install: ${[...problems].join("; ")}. Nothing was changed; run bun run hooks:install again once ${problems.size > 1 ? "these are" : "this is"} gone.`,
    );
  }

  // The checks to pin: origin/main's, else the local main branch's when asked; never a checkout's or another branch's.
  const withChecks = (ref: string): string | undefined => {
    const sha = git(checkout, "rev-parse", "--verify", "--quiet", `${ref}^{commit}`).stdout.trim();
    return sha !== "" && git(checkout, "cat-file", "-e", `${sha}:${SCRIPT}`).status === 0 ? sha : undefined;
  };
  const origin = withChecks("refs/remotes/origin/main");
  const localMain = origin === undefined ? withChecks("refs/heads/main") : undefined;
  if (origin === undefined && localMain === undefined) {
    throw new Error(
      `hooks:install: neither origin/main nor your local main has the privacy checks (${SCRIPT}); run git fetch origin and bun run hooks:install again`,
    );
  }
  if (origin === undefined && !fromLocalMain) {
    throw new Error(
      `hooks:install: origin/main has no privacy checks yet. Your local main (commit ${short(localMain ?? "")}) has them, but origin has not reviewed that copy; if you trust it, pin it with bun run hooks:install --from-local-main`,
    );
  }
  const pinFrom = origin ?? localMain ?? "";

  // Pin: extract into a new folder beside the old one, then swap.
  const pinned = join(common, PINNED_CHECKS);
  if (existsSync(pinned) && !existsSync(join(pinned, "commit"))) {
    throw new Error(`hooks:install: ${pinned} is there but was not made by this installer; move it away and run again`);
  }
  const staging = mkdtempSync(join(common, `${PINNED_CHECKS}.new-`));
  try {
    out(checkout, "archive", "--format=tar", "-o", join(staging, "checks.tar"), pinFrom, ...CHECKS_PATHS);
    const tar = spawnSync("tar", ["-xf", join(staging, "checks.tar"), "-C", staging], { encoding: "utf8" });
    if (tar.status !== 0) throw new Error(`hooks:install: the checks cannot be extracted: ${tar.stderr.trim()}`);
    rmSync(join(staging, "checks.tar"));
    writeFileSync(join(staging, "commit"), `${pinFrom}\n`);
    rmSync(pinned, { recursive: true, force: true });
    renameSync(staging, pinned);
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
  log(
    origin === undefined
      ? `hooks:install: pinned the privacy checks from your local main (commit ${short(pinFrom)}), which origin/main does not have yet, as --from-local-main asked; a push runs them until origin/main has the checks`
      : `hooks:install: pinned the privacy checks from origin/main (commit ${short(pinFrom)}) in the Git folder; a push runs them only while origin/main has none`,
  );

  // The launcher replaces only itself, in one rename, so a push never finds the hook missing or half written.
  mkdirSync(dirname(target), { recursive: true });
  const staged = `${target}.hooks-install`;
  writeFileSync(staged, LAUNCHER, { mode: 0o755 });
  chmodSync(staged, 0o755);
  renameSync(staged, target);
  verifyHook(checkout, env);

  // Running an installer from an unmerged branch is allowed (the launcher is fixed), but never silently.
  const self = readFileSync(fileURLToPath(import.meta.url), "utf8");
  const onMain = git(checkout, "show", "refs/remotes/origin/main:packages/checks/src/hooks.ts");
  if (onMain.status !== 0 || onMain.stdout !== self) {
    log(
      "hooks:install: note: this installer is not the copy on origin/main (not merged yet, or changed); the launcher it wrote is this checkout's",
    );
  }
  log(
    "hooks:install: the pre-push launcher is installed; every worktree of this clone runs origin/main's privacy checks, or the pinned copy while origin/main has none",
  );
}
