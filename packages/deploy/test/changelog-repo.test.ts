/**
 * The repository's own release notes stay in the shape the release step reads (AGENTS.md, "Changelog"): a pull
 * request that writes a numbered entry by hand, or a note file the step would refuse, fails here before it merges.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parseChangelog, parseFragment } from "../src/changelog.ts";
import { NOTE_NAME } from "../src/changelog-cli.ts";
import { REPO_ROOT } from "./helpers.ts";

const CHANGES = join(REPO_ROOT, "docs", "changes");

test("CHANGELOG.md has an Unreleased section and its newest release names its deploy run", () => {
  const { releases } = parseChangelog(readFileSync(join(REPO_ROOT, "CHANGELOG.md"), "utf8"));
  expect(releases[0]?.run).not.toBeNull();
});

test.each(readdirSync(CHANGES).filter((file) => file !== "README.md"))(
  "docs/changes/%s is a note the release step accepts",
  (file) => {
    expect(file).toMatch(NOTE_NAME);
    expect(() => parseFragment(file, readFileSync(join(CHANGES, file), "utf8"))).not.toThrow();
  },
);
