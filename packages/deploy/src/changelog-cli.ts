/**
 * `bun run changelog:release [--dry-run] [--ref <git ref>]`: numbers the releases since the changelog's newest one
 * from the `deploy-public` runs that put a build live, folds the note files in `docs/changes/` into them, writes
 * CHANGELOG.md and deletes the folded notes (AGENTS.md, "Changelog").
 *
 * Three rules keep it safe. One snapshot: the ref (default `origin/main`) is resolved once to a commit, and every
 * read (CHANGELOG.md, the notes, the history) names only that commit, so a fetch during the run changes nothing.
 * Check, then write: the checkout must be that commit, clean, with every file to write or delete present as a
 * regular file, checked again just before writing. Fail closed: anything the inputs cannot vouch for stops the step.
 * `--dry-run` and `--preview` never write.
 *
 * `bun run changelog:release --preview [--ref <git ref>]` prints the notes waiting at the ref (default `HEAD`) as one
 * release would show them.
 */
import { spawnSync } from "node:child_process";
import { lstatSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import type { DeployAttempt, PendingFragment } from "./changelog.ts";
import { applyReleases, combineNotes, parseChangelog, parseFragment, planReleases } from "./changelog.ts";
import type { GitHub } from "./changelog-github.ts";
import { fetchAttempt, fetchDeployAttempts, githubCli } from "./changelog-github.ts";

const CHANGES = "docs/changes";

function git(root: string, args: readonly string[]): string {
  const result = spawnSync("git", ["--literal-pathspecs", ...args], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0) throw new Error(`changelog: git ${args.join(" ")} failed: ${result.stderr.trim()}`);
  return result.stdout;
}

/** The commit `ref` names, resolved once; the raw argument reaches git only here, after `--end-of-options`. */
function resolveCommit(root: string, ref: string): string {
  if (ref.startsWith("-")) throw new Error(`changelog: --ref "${ref}" starts with "-"; name a branch, tag or commit`);
  const sha = spawnSync("git", ["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`], {
    cwd: root,
    encoding: "utf8",
  }).stdout.trim();
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error(`changelog: --ref "${ref}" names no commit`);
  return sha;
}

/** CHANGELOG.md and the note files at commit `sha`, each note with the first-parent commit that added it. */
function readSnapshot(root: string, sha: string): { changelog: string; fragments: PendingFragment[] } {
  const changelog = git(root, ["show", `${sha}:CHANGELOG.md`]);
  // -z: names arrive unquoted, NUL-separated, so a name git would quote (non-ASCII, spaces) survives.
  const files = git(root, ["ls-tree", "-z", "--name-only", sha, "--", `${CHANGES}/`])
    .split("\0")
    .map((path) => path.slice(CHANGES.length + 1))
    .filter((file) => file.endsWith(".md") && file !== "README.md")
    .sort();
  const fragments = files.map((file) => {
    const notes = parseFragment(file, git(root, ["show", `${sha}:${CHANGES}/${file}`]));
    const added = git(root, [
      "log",
      "--first-parent",
      "--diff-filter=A",
      "--format=%H",
      sha,
      "--",
      `${CHANGES}/${file}`,
    ]);
    return { file, commit: added.trim().split("\n")[0] || null, notes };
  });
  return { changelog, fragments };
}

/**
 * Refuses unless HEAD is `sha`, nothing is changed, and each of `paths` is a regular file in the working tree (a
 * sparse checkout can leave a committed file out while reporting itself clean).
 */
function checkCheckout(root: string, sha: string, ref: string, paths: readonly string[]): void {
  const head = git(root, ["rev-parse", "HEAD"]).trim();
  if (head !== sha) {
    throw new Error(
      `changelog: HEAD ${head.slice(0, 7)} is not ${ref} (${sha.slice(0, 7)}); release from a new branch of ${ref}`,
    );
  }
  if (git(root, ["status", "--porcelain"]).trim() !== "") {
    throw new Error(`changelog: the checkout has uncommitted changes; release from a clean branch of ${ref}`);
  }
  for (const path of paths) {
    if (!lstatSync(join(root, path), { throwIfNoEntry: false })?.isFile()) {
      throw new Error(`changelog: ${path} is not a regular file in this checkout (sparse?); release from a full one`);
    }
  }
}

export interface ReleaseDeps {
  readonly root: string;
  readonly github: () => GitHub;
  readonly log: (line: string) => void;
}

export async function release(argv: readonly string[], { root, github: connect, log }: ReleaseDeps): Promise<number> {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      "dry-run": { type: "boolean", default: false },
      preview: { type: "boolean", default: false },
      ref: { type: "string" },
    },
    strict: true,
  });
  const ref = values.ref ?? (values.preview ? "HEAD" : "origin/main");
  const sha = resolveCommit(root, ref);
  const { changelog, fragments } = readSnapshot(root, sha);
  if (values.preview) {
    log(combineNotes(fragments.map((f) => f.notes)));
    return 0;
  }
  const writing = !values["dry-run"];
  if (writing) checkCheckout(root, sha, ref, ["CHANGELOG.md"]);

  const newest = parseChangelog(changelog).releases[0];
  if (!newest?.run) throw new Error("changelog: CHANGELOG.md has no release with a run link to continue from");
  const github = connect();
  const cutoff = fetchAttempt(newest.run, github);
  const byKey = new Map<string, DeployAttempt>();
  for (const a of [cutoff, ...fetchDeployAttempts(cutoff.deployedAt, github)]) byKey.set(`${a.runId}/${a.attempt}`, a);
  log(`changelog: ${github.requests()} GitHub API requests through gh`);
  const mainCommits = git(root, ["rev-list", "--first-parent", "--reverse", sha]).trim().split("\n");
  const releases = planReleases({ changelog, attempts: [...byKey.values()], mainCommits, fragments });
  const last = releases[releases.length - 1];
  if (!last) {
    log(`changelog: no deploy since ${newest.version}; nothing to release`);
    return 0;
  }
  for (const r of releases) {
    log(
      `changelog: ${r.version} is run ${r.attempt.runId} attempt ${r.attempt.attempt} (${r.attempt.headSha.slice(0, 7)}), notes: ${r.files.join(", ") || "none"}`,
    );
    for (const commit of r.unnoted) log(`changelog:   commit ${commit.slice(0, 7)} added no note`);
  }
  const updated = applyReleases(changelog, releases);
  const written = parseChangelog(updated).releases[0]?.run;
  if (written?.runId !== last.attempt.runId || written.attempt !== last.attempt.attempt) {
    throw new Error("changelog: the new CHANGELOG.md does not read back with the last release on top");
  }
  if (!writing) {
    const newestFirst = [...releases].reverse();
    log(["", ...newestFirst.map((r) => r.entry), ...newestFirst.map((r) => r.link)].join("\n"));
    return 0;
  }
  const notes = releases.flatMap((r) => r.files.map((file) => `${CHANGES}/${file}`));
  checkCheckout(root, sha, ref, ["CHANGELOG.md", ...notes]);
  writeFileSync(join(root, "CHANGELOG.md"), updated);
  for (const path of notes) unlinkSync(join(root, path));
  return 0;
}

if (import.meta.main) {
  try {
    process.exitCode = await release(process.argv.slice(2), {
      root: fileURLToPath(new URL("../../../", import.meta.url)),
      github: () => githubCli(),
      log: (line) => console.log(line),
    });
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
