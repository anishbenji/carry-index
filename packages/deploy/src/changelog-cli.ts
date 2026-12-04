/**
 * `bun run changelog:release [--dry-run] [--ref <git ref>]`: numbers the releases since the changelog's newest one
 * from the `deploy-public` runs that put a build live, folds the note files in `docs/changes/` into them, writes
 * CHANGELOG.md and deletes the folded notes (AGENTS.md, "Changelog"). Every input comes from one commit, the ref
 * (default `origin/main`): its CHANGELOG.md, its notes and its history. Writing needs a clean checkout of exactly
 * that commit, so what is written matches what was read; `--dry-run` only prints.
 *
 * `bun run changelog:release --preview [--ref <git ref>]` prints the notes waiting at the ref (default `HEAD`) as one
 * release would show them.
 */
import { spawnSync } from "node:child_process";
import { unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import type { DeployAttempt, PendingFragment } from "./changelog.ts";
import { applyReleases, combineNotes, parseChangelog, parseFragment, planReleases } from "./changelog.ts";
import { fetchAttempt, fetchDeployAttempts, githubCli } from "./changelog-github.ts";

const CHANGES = "docs/changes";

function git(root: string, args: readonly string[]): string {
  const result = spawnSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0) throw new Error(`changelog: git ${args.join(" ")} failed: ${result.stderr.trim()}`);
  return result.stdout;
}

/** CHANGELOG.md and the note files as committed at `ref`, each note with the first-parent commit that added it. */
export function readSnapshot(root: string, ref: string): { changelog: string; fragments: PendingFragment[] } {
  const changelog = git(root, ["show", `${ref}:CHANGELOG.md`]);
  const files = git(root, ["ls-tree", "--name-only", `${ref}`, `${CHANGES}/`])
    .split("\n")
    .map((path) => path.slice(CHANGES.length + 1))
    .filter((file) => file.endsWith(".md") && file !== "README.md")
    .sort();
  const fragments = files.map((file) => {
    const notes = parseFragment(file, git(root, ["show", `${ref}:${CHANGES}/${file}`]));
    const added = git(root, [
      "log",
      "--first-parent",
      "--diff-filter=A",
      "--format=%H",
      ref,
      "--",
      `${CHANGES}/${file}`,
    ]);
    return { file, commit: added.trim().split("\n")[0] || null, notes };
  });
  return { changelog, fragments };
}

/** Refuses unless HEAD is `ref` and the checkout has no changes, so the files written are the ones read. */
export function assertCheckoutIsRef(root: string, ref: string): void {
  const head = git(root, ["rev-parse", "HEAD"]).trim();
  const target = git(root, ["rev-parse", `${ref}^{commit}`]).trim();
  if (head !== target) {
    throw new Error(
      `changelog: HEAD ${head.slice(0, 7)} is not ${ref} (${target.slice(0, 7)}); release from a new branch of ${ref}`,
    );
  }
  if (git(root, ["status", "--porcelain"]).trim() !== "") {
    throw new Error(`changelog: the checkout has uncommitted changes; release from a clean branch of ${ref}`);
  }
}

async function main(argv: readonly string[], root: string): Promise<number> {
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
  const { changelog, fragments } = readSnapshot(root, ref);
  if (values.preview) {
    console.log(combineNotes(fragments.map((f) => f.notes)));
    return 0;
  }
  const writing = !values["dry-run"];
  if (writing) assertCheckoutIsRef(root, ref);

  const newest = parseChangelog(changelog).releases[0];
  if (!newest?.run) throw new Error("changelog: CHANGELOG.md has no release with a run link to continue from");
  const github = githubCli();
  const cutoff = fetchAttempt(newest.run, github);
  const byKey = new Map<string, DeployAttempt>();
  for (const a of [cutoff, ...fetchDeployAttempts(cutoff.deployedAt, github)]) byKey.set(`${a.runId}/${a.attempt}`, a);
  console.log(`changelog: ${github.requests()} GitHub API requests through gh`);
  const mainCommits = git(root, ["rev-list", "--first-parent", "--reverse", ref]).trim().split("\n");
  const releases = planReleases({ changelog, attempts: [...byKey.values()], mainCommits, fragments });

  if (releases.length === 0) {
    console.log(`changelog: no deploy since ${newest.version}; nothing to release`);
    return 0;
  }
  for (const r of releases) {
    console.log(
      `changelog: ${r.version} is run ${r.attempt.runId} attempt ${r.attempt.attempt} (${r.attempt.headSha.slice(0, 7)}), notes: ${r.files.join(", ") || "none"}`,
    );
    for (const commit of r.unnoted) console.log(`changelog:   commit ${commit.slice(0, 7)} added no note`);
  }
  const updated = applyReleases(changelog, releases);
  if (!writing) {
    const newestFirst = [...releases].reverse();
    console.log(["", ...newestFirst.map((r) => r.entry), ...newestFirst.map((r) => r.link)].join("\n"));
    return 0;
  }
  writeFileSync(join(root, "CHANGELOG.md"), updated);
  for (const r of releases) for (const file of r.files) unlinkSync(join(root, CHANGES, file));
  return 0;
}

if (import.meta.main) {
  try {
    process.exitCode = await main(process.argv.slice(2), fileURLToPath(new URL("../../../", import.meta.url)));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
