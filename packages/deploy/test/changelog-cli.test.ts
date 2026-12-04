/**
 * The release step reads its inputs from one pinned commit (review r1, Sol): the notes and CHANGELOG.md come from the
 * release ref, the same ref that decides what shipped, and it writes only into a clean checkout of that ref.
 */
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { assertCheckoutIsRef, readSnapshot } from "../src/changelog-cli.ts";
import type { TempDir } from "./helpers.ts";
import { tempDir, writeTree } from "./helpers.ts";

const CHANGELOG = "# Changelog\n\n## [Unreleased]\n\nNotes wait in docs/changes/.\n";
const NOTE = "No change to the site. A new check runs in CI.\n";

let dir: TempDir | undefined;
afterEach(() => dir?.cleanup());

/** A scratch repository whose `main` holds a changelog and one note; a synthetic identity, isolated from the user's. */
function scratch() {
  dir = tempDir("cj-changelog-cli-");
  const root = dir.root;
  const email = ["synthetic", "example.com"].join("@");
  const env = {
    PATH: process.env.PATH ?? "",
    HOME: root,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "synthetic",
    GIT_AUTHOR_EMAIL: email,
    GIT_COMMITTER_NAME: "synthetic",
    GIT_COMMITTER_EMAIL: email,
  };
  const git = (...args: string[]): string => {
    const result = spawnSync("git", args, { cwd: root, env, encoding: "utf8" });
    if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
    return result.stdout.trim();
  };
  git("init", "-q", "-b", "main");
  writeTree(root, { "CHANGELOG.md": CHANGELOG, "docs/changes/README.md": "# Notes\n", "docs/changes/71-a.md": NOTE });
  git("add", ".");
  git("commit", "-q", "-m", "first");
  return { root, git };
}

describe("reading the release ref", () => {
  test("takes the changelog and notes from the ref, not the working tree, each with the commit that added it", () => {
    const { root, git } = scratch();
    writeFileSync(join(root, "docs/changes/71-a.md"), "### Added\n\n- Only in the working tree.\n");
    writeFileSync(join(root, "docs/changes/72-local.md"), NOTE);
    const snapshot = readSnapshot(root, "main");
    expect(snapshot.changelog).toBe(CHANGELOG);
    expect(snapshot.fragments.map((f) => [f.file, f.commit, f.notes.prose])).toStrictEqual([
      ["71-a.md", git("rev-parse", "main"), ["A new check runs in CI."]],
    ]);
  });

  test("refuses a malformed note on the ref", () => {
    const { root, git } = scratch();
    writeFileSync(join(root, "docs/changes/73-bad.md"), "## [2026.12.05.3] - 2026-12-05\n");
    git("add", ".");
    git("commit", "-q", "-m", "bad note");
    expect(() => readSnapshot(root, "main")).toThrow(/73-bad\.md/);
  });
});

describe("writing only into a clean checkout of the ref", () => {
  test("passes when HEAD is the ref and nothing is changed", () => {
    const { root } = scratch();
    expect(() => assertCheckoutIsRef(root, "main")).not.toThrow();
  });

  test("refuses when HEAD is not the ref", () => {
    const { root, git } = scratch();
    git("switch", "-q", "-c", "behind");
    git("switch", "-q", "main");
    writeTree(root, { "docs/changes/74-new.md": NOTE });
    git("add", ".");
    git("commit", "-q", "-m", "newer main");
    git("switch", "-q", "behind");
    expect(() => assertCheckoutIsRef(root, "main")).toThrow(/HEAD .* is not main/);
  });

  test("refuses when the working tree has changes", () => {
    const { root } = scratch();
    writeFileSync(join(root, "CHANGELOG.md"), `${CHANGELOG}\nEdited.\n`);
    expect(() => assertCheckoutIsRef(root, "main")).toThrow(/uncommitted changes/);
  });
});
