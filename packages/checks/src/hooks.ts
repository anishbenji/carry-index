import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, isAbsolute, join } from "node:path";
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
  /** Install over another hooks setup: keep a foreign pre-push hook aside and take over core.hooksPath. */
  force?: boolean | undefined;
  /** Pin the checks from the local main branch, which origin/main does not have yet. */
  fromLocalMain?: boolean | undefined;
}

/** The CLI's options: `--force` and `--from-local-main`. */
export function parseInstallArgs(args: readonly string[]): { force?: boolean; fromLocalMain?: boolean } {
  const options: { force?: boolean; fromLocalMain?: boolean } = {};
  for (const arg of args) {
    if (arg === "--force") options.force = true;
    else if (arg === "--from-local-main") options.fromLocalMain = true;
    else
      throw new Error(`hooks:install: unknown option ${JSON.stringify(arg)}; it takes --force and --from-local-main`);
  }
  return options;
}

const short = (sha: string): string => sha.slice(0, 12);

const realOrSelf = (path: string): string => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};

/**
 * Writes the launcher to `<git common dir>/hooks/pre-push` for the repository holding `checkout` and pins a reviewed
 * copy of the checks beside it: origin/main's, or, only with `fromLocalMain`, the local main branch's. Every conflict
 * (another core.hooksPath, a pre-push hook it did not write) is found before anything changes, and stops it unless
 * `force`. A core.hooksPath that resolves to this clone's old tracked `.githooks` folder is unset: with it, any
 * branch checked out could run its own hooks.
 */
export function installHook(
  checkout: string,
  { log = () => {}, env = process.env, force = false, fromLocalMain = false }: InstallOptions = {},
): void {
  const gitEnv = { ...env, GIT_NO_REPLACE_OBJECTS: "1" };
  const git = (...args: string[]) => spawnSync("git", args, { cwd: checkout, env: gitEnv, encoding: "utf8" });
  const out = (...args: string[]): string => {
    const result = git(...args);
    if (result.status !== 0) throw new Error(`hooks:install: git ${args.join(" ")} failed: ${result.stderr.trim()}`);
    return result.stdout.trim();
  };

  const common = out("rev-parse", "--path-format=absolute", "--git-common-dir");
  const hooks = join(common, "hooks");
  const target = join(hooks, "pre-push");
  const worktrees = out("worktree", "list", "--porcelain")
    .split("\n")
    .filter((line) => line.startsWith("worktree "))
    .map((line) => realOrSelf(line.slice("worktree ".length)));
  const legacy = (value: string): boolean =>
    value === ".githooks" ||
    value === "./.githooks" ||
    (isAbsolute(value) && basename(value) === ".githooks" && worktrees.includes(realOrSelf(dirname(value))));

  // Find every conflict first: nothing changes until all are known.
  const settings = git("config", "--show-scope", "--get-all", "core.hooksPath")
    .stdout.split("\n")
    .filter((line) => line !== "")
    .map((line) => {
      const tab = line.indexOf("\t");
      return { scope: line.slice(0, tab), value: line.slice(tab + 1) };
    });
  const foreign = settings.filter((s) => !(s.scope === "local" && legacy(s.value)));
  const foreignHook = existsSync(target) && !readFileSync(target, "utf8").includes(LAUNCHER_MARKER);
  const backup = join(hooks, "pre-push.before-hooks-install");
  const conflicts = [
    ...foreign.map(
      ({ scope }) =>
        `core.hooksPath is set in the ${scope} config to another hooks folder, so Git would not run the launcher`,
    ),
    ...(foreignHook ? [`a pre-push hook this installer did not write is already there (${target})`] : []),
  ];
  if (conflicts.length > 0 && !force) {
    throw new Error(
      `hooks:install: ${conflicts.join("; ")}. Nothing was changed. Run bun run hooks:install --force to install anyway: it unsets core.hooksPath in this clone's config (or overrides one from another config for this clone) and keeps the old pre-push hook as ${basename(backup)}`,
    );
  }
  if (foreign.some((s) => s.scope !== "local" && s.scope !== "global" && s.scope !== "system")) {
    throw new Error(
      "hooks:install: core.hooksPath is set in a worktree or command-line config, which this clone's config cannot override; unset it and run bun run hooks:install again",
    );
  }
  if (foreignHook && existsSync(backup)) {
    throw new Error(`hooks:install: ${backup} is already there; move it away and run bun run hooks:install again`);
  }

  // The checks to pin: origin/main's, else the local main branch's when asked; never a checkout's or another branch's.
  const withChecks = (ref: string): string | undefined => {
    const sha = git("rev-parse", "--verify", "--quiet", `${ref}^{commit}`).stdout.trim();
    return sha !== "" && git("cat-file", "-e", `${sha}:${SCRIPT}`).status === 0 ? sha : undefined;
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
    out("archive", "--format=tar", "-o", join(staging, "checks.tar"), pinFrom, ...CHECKS_PATHS);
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

  // Every local setting left is the legacy folder, or another that --force takes over.
  if (settings.some((s) => s.scope === "local")) {
    out("config", "--local", "--unset-all", "core.hooksPath");
    log("hooks:install: unset core.hooksPath in this clone's config");
  }
  if (foreign.some((s) => s.scope === "global" || s.scope === "system")) {
    out("config", "--local", "core.hooksPath", hooks);
    log("hooks:install: set core.hooksPath in this clone's config to its own hooks folder, over the global setting");
  }
  mkdirSync(hooks, { recursive: true });
  if (foreignHook) {
    renameSync(target, backup);
    log(`hooks:install: kept the old pre-push hook as ${backup}`);
  }
  const staged = `${target}.hooks-install`;
  writeFileSync(staged, LAUNCHER, { mode: 0o755 });
  chmodSync(staged, 0o755);
  renameSync(staged, target);

  // Running an installer from an unmerged branch is allowed (the launcher is fixed), but never silently.
  const self = readFileSync(fileURLToPath(import.meta.url), "utf8");
  const onMain = git("show", "refs/remotes/origin/main:packages/checks/src/hooks.ts");
  if (onMain.status !== 0 || onMain.stdout !== self) {
    log(
      "hooks:install: note: this installer is not the copy on origin/main (not merged yet, or changed); the launcher it wrote is this checkout's",
    );
  }
  log(
    "hooks:install: the pre-push launcher is installed; every worktree of this clone runs origin/main's privacy checks, or the pinned copy while origin/main has none",
  );
}
