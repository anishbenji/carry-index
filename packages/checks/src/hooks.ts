import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** The line the installer knows its own launcher by, so it never overwrites a hook someone else wrote. */
export const LAUNCHER_MARKER = "carry-index pre-push launcher";

/**
 * The pre-push hook `bun run hooks:install` writes into the Git folder every worktree shares. It is fixed and
 * branch-independent: it runs the privacy checks from the remote's main branch (packages/checks/src/cli/pre-push.ts
 * there), so the branch being pushed, or any branch checked out, never chooses the code or policy that checks it.
 * Git passes the remote's name or, when a push names a URL, the URL, which can hold credentials: the launcher reads
 * only the first argument, to find a configured remote's main, and prints neither.
 */
export const LAUNCHER = `#!/bin/sh
# ${LAUNCHER_MARKER}, written by bun run hooks:install (packages/checks/src/hooks.ts). It runs
# the privacy checks from the remote's main branch, so the branch being pushed cannot change the checks that scan
# it. Only while main has no checks yet does it run this checkout's copy, with a warning. Never push with
# --no-verify.
set -u
refuse() {
  echo "pre-push: $1; push refused, nothing was sent" >&2
  exit 1
}
[ $# -ge 1 ] || refuse "git named no remote"
remote=$1
command -v node > /dev/null 2>&1 || refuse "node is not on PATH, so the privacy checks cannot run"
top=$(git rev-parse --show-toplevel < /dev/null) || refuse "this is not a Git checkout"
cd "$top" || refuse "the checkout cannot be entered"
main=
if git remote < /dev/null | grep -qxF -e "$remote"; then
  main=$(git rev-parse --verify --quiet "refs/remotes/$remote/main^{commit}" < /dev/null)
fi
[ -n "$main" ] || main=$(git rev-parse --verify --quiet "refs/remotes/origin/main^{commit}" < /dev/null)
[ -n "$main" ] || refuse "no fetched copy of the remote's main branch to take the checks from; run git fetch and push again"
tmp=$(mktemp -d) || refuse "no temporary folder could be made"
trap 'rm -rf "$tmp"' EXIT
trap 'exit 1' HUP INT TERM
checks=packages/checks/src/cli/pre-push.ts
if git cat-file -e "$main:$checks" < /dev/null 2> /dev/null; then
  git archive --format=tar -o "$tmp/checks.tar" "$main" packages/checks/package.json packages/checks/src < /dev/null &&
    tar -xf "$tmp/checks.tar" -C "$tmp" ||
    refuse "the privacy checks cannot be read from the remote's main branch"
  program=$tmp/$checks
elif [ -f "$checks" ]; then
  echo "pre-push: warning: the remote's main branch has no privacy checks yet, so this checkout's copy runs" >&2
  program=$top/$checks
else
  refuse "neither the remote's main branch nor this checkout has the privacy checks"
fi
node "$program" "$main"
exit $?
`;

interface InstallOptions {
  /** Where notes go; the CLI prints them. */
  log?: ((line: string) => void) | undefined;
  /** The environment git runs with. */
  env?: NodeJS.ProcessEnv | undefined;
}

/**
 * Writes the launcher to `<git common dir>/hooks/pre-push` for the repository holding `checkout`, and unsets a
 * `core.hooksPath` that points at the old tracked `.githooks` folder (with it set, any branch checked out could run
 * its own hooks). Throws, changing nothing more, when another `core.hooksPath` would stop Git running the launcher
 * or a pre-push hook it did not write is already there.
 */
export function installHook(checkout: string, { log = () => {}, env = process.env }: InstallOptions = {}): void {
  const git = (...args: string[]) => spawnSync("git", args, { cwd: checkout, env, encoding: "utf8" });
  const out = (...args: string[]): string => {
    const result = git(...args);
    if (result.status !== 0) throw new Error(`hooks:install: git ${args.join(" ")} failed: ${result.stderr.trim()}`);
    return result.stdout.trim();
  };

  for (const value of git("config", "--local", "--get-all", "core.hooksPath").stdout.split("\n")) {
    if (value === ".githooks" || value.endsWith("/.githooks")) {
      out("config", "--local", "--unset-all", "core.hooksPath");
      log("hooks:install: unset core.hooksPath, which pointed at the tracked .githooks folder");
      break;
    }
  }
  const still = git("config", "--show-scope", "--get", "core.hooksPath");
  if (still.status === 0) {
    const scope = still.stdout.split("\t")[0] ?? "a";
    throw new Error(
      `hooks:install: core.hooksPath is set in the ${scope} config, so Git would not run the launcher; unset it (git config --${scope} --unset core.hooksPath) and run bun run hooks:install again`,
    );
  }

  const hooks = join(out("rev-parse", "--path-format=absolute", "--git-common-dir"), "hooks");
  const target = join(hooks, "pre-push");
  if (existsSync(target) && !readFileSync(target, "utf8").includes(LAUNCHER_MARKER)) {
    throw new Error(
      `hooks:install: a pre-push hook this installer did not write is already there (${target}); move it away and run bun run hooks:install again`,
    );
  }
  mkdirSync(hooks, { recursive: true });
  const staged = `${target}.hooks-install`;
  writeFileSync(staged, LAUNCHER, { mode: 0o755 });
  chmodSync(staged, 0o755);
  renameSync(staged, target);

  // Running an installer from an unmerged branch is allowed (the launcher is fixed), but never silently.
  const self = readFileSync(fileURLToPath(import.meta.url), "utf8");
  const onMain = git("show", "refs/remotes/origin/main:packages/checks/src/hooks.ts");
  if (onMain.status !== 0 || onMain.stdout !== self) {
    log(
      "hooks:install: note: this installer is not the copy on the remote's main branch (not merged yet, or changed); the launcher it wrote is this checkout's",
    );
  }
  log("hooks:install: the pre-push launcher is installed; every worktree of this clone runs main's privacy checks");
}
