/**
 * `bun run changelog:release [--dry-run] [--ref <git ref>]`: numbers the releases since the changelog's newest one
 * from the `deploy-public` runs that put a build live, folds the note files in `docs/changes/` into them, writes
 * CHANGELOG.md and deletes the folded notes. Run it on a branch from a freshly fetched `origin/main`, and open the
 * result as a pull request (AGENTS.md, "Changelog").
 *
 * `bun run changelog:release --preview` prints the notes waiting in `docs/changes/` as one release would show them.
 */
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import type { DeployAttempt, PendingFragment } from "./changelog.ts";
import { applyReleases, combineNotes, parseChangelog, parseFragment, planReleases } from "./changelog.ts";
import { fetchAttempt, fetchDeployAttempts } from "./changelog-github.ts";
import { withTimeout } from "./check3.ts";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const CHANGELOG = join(ROOT, "CHANGELOG.md");
const CHANGES = join(ROOT, "docs", "changes");

function git(args: readonly string[]): string {
  const result = spawnSync("git", args, { cwd: ROOT, encoding: "utf8" });
  if (result.status !== 0) throw new Error(`changelog: git ${args.join(" ")} failed: ${result.stderr.trim()}`);
  return result.stdout.trim();
}

/** The note files, each with the commit on `ref` that added it (null while it is only on this branch). */
export function readFragments(ref: string): PendingFragment[] {
  return readdirSync(CHANGES)
    .filter((file) => file.endsWith(".md") && file !== "README.md")
    .sort()
    .map((file) => {
      const notes = parseFragment(file, readFileSync(join(CHANGES, file), "utf8"));
      const added = git(["log", "--first-parent", "--diff-filter=A", "--format=%H", ref, "--", `docs/changes/${file}`]);
      return { file, commit: added.split("\n")[0] || null, notes };
    });
}

async function main(argv: readonly string[]): Promise<number> {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      "dry-run": { type: "boolean", default: false },
      preview: { type: "boolean", default: false },
      ref: { type: "string", default: "origin/main" },
    },
    strict: true,
  });
  const ref = values.ref;
  const fragments = readFragments(ref);
  if (values.preview) {
    console.log(combineNotes(fragments.map((f) => f.notes)));
    return 0;
  }

  const text = readFileSync(CHANGELOG, "utf8");
  const newest = parseChangelog(text).releases[0];
  if (!newest?.run) throw new Error("changelog: CHANGELOG.md has no release to continue from");
  const fetch = withTimeout((url, init) => globalThis.fetch(url, init), 30_000);
  const cutoff = await fetchAttempt(newest.run, fetch);
  const byKey = new Map<string, DeployAttempt>();
  for (const a of [cutoff, ...(await fetchDeployAttempts(cutoff.deployedAt, fetch))]) {
    byKey.set(`${a.runId}/${a.attempt}`, a);
  }
  const mainCommits = git(["rev-list", "--first-parent", "--reverse", ref]).split("\n");
  const releases = planReleases({ changelog: text, attempts: [...byKey.values()], mainCommits, fragments });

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
  const updated = applyReleases(text, releases);
  if (values["dry-run"]) {
    const newestFirst = [...releases].reverse();
    console.log(["", ...newestFirst.map((r) => r.entry), ...newestFirst.map((r) => r.link)].join("\n"));
    return 0;
  }
  writeFileSync(CHANGELOG, updated);
  for (const r of releases) for (const file of r.files) unlinkSync(join(CHANGES, file));
  return 0;
}

if (import.meta.main) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
