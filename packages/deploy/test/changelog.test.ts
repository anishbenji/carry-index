/**
 * The release-notes step (AGENTS.md, "Changelog"): pull requests write one note file each in `docs/changes/`, and
 * `bun run changelog:release` turns the deploy runs that put a build live into numbered releases. All data here is
 * synthetic: run ids, commits and notes.
 */
import { describe, expect, test } from "vitest";
import type { DeployAttempt, PendingFragment } from "../src/changelog.ts";
import {
  applyReleases,
  combineNotes,
  istParts,
  parseChangelog,
  parseFragment,
  planReleases,
} from "../src/changelog.ts";

const sha = (n: number): string => `aaaaaa${n.toString(16)}`.padEnd(40, "0");
const MAIN = [sha(1), sha(2), sha(3), sha(4), sha(5), sha(6)];
const RUNS = "https://github.com/anishbenji/carry-index/actions/runs";

/** A changelog whose last release is run 100 attempt 1, which deployed MAIN[1] at 10:00 IST on 1 Dec 2026. */
const CHANGELOG = `# Changelog

Preamble.

## [Unreleased]

Notes wait in docs/changes/.

## [2026.12.01.2] - 2026-12-01

Deployed 10:00 IST ([run](${RUNS}/100/attempts/1)).

### Added

- Something.

## [2026.12.01.1] - 2026-12-01

Deployed 09:00 IST ([run](${RUNS}/99/attempts/1)).

No change to the site.

[Unreleased]: https://github.com/anishbenji/carry-index/compare/aaaaaa2...main
[2026.12.01.2]: https://github.com/anishbenji/carry-index/compare/aaaaaa1...aaaaaa2
[2026.12.01.1]: ${RUNS}/99/attempts/1
`;

const LAST: DeployAttempt = { runId: 100, attempt: 1, headSha: sha(2), deployedAt: "2026-12-01T04:30:00Z" };

function fragment(file: string, commit: string | null, text: string): PendingFragment {
  return { file, commit, notes: parseFragment(file, text) };
}

const VISIBLE = "### Changed\n\n- The listing loads faster.\n";
const QUIET = "No change to the site. A new check runs in CI.\n";

describe("IST date and time", () => {
  test.each([
    ["2026-12-04T18:29:59Z", "2026-12-04", "23:59"],
    ["2026-12-04T18:30:00Z", "2026-12-05", "00:00"],
    ["2026-12-04T20:42:57Z", "2026-12-05", "02:12"],
    ["2026-12-31T19:00:00Z", "2027-01-01", "00:30"],
  ])("%s is %s %s IST", (iso, date, time) => {
    expect(istParts(iso)).toStrictEqual({ date, time });
  });

  test("refuses a time that is not an ISO instant", () => {
    expect(() => istParts("yesterday")).toThrow(/not a time/);
  });
});

describe("note files", () => {
  test("a visible change keeps its sections in Keep a Changelog order", () => {
    const body = combineNotes([
      parseFragment("b.md", "### Fixed\n\n- A fix.\n"),
      parseFragment("a.md", "### Added\n\n- A page.\n\n### Fixed\n\n- Another fix.\n"),
    ]);
    expect(body).toBe("### Added\n\n- A page.\n\n### Fixed\n\n- A fix.\n- Another fix.");
  });

  test("notes with no visible change say so once, then their detail", () => {
    const body = combineNotes([parseFragment("a.md", QUIET), parseFragment("b.md", "No change to the site.\n")]);
    expect(body).toBe("No change to the site. A new check runs in CI.");
  });

  test("with a visible change, the quiet notes' detail comes first without the no-change line", () => {
    const body = combineNotes([parseFragment("a.md", QUIET), parseFragment("b.md", VISIBLE)]);
    expect(body).toBe("A new check runs in CI.\n\n### Changed\n\n- The listing loads faster.");
  });

  test("no notes at all is a release with no change to the site", () => {
    expect(combineNotes([])).toBe("No change to the site.");
  });

  test.each([
    ["an empty file", ""],
    ["a release heading", "## [2026.12.01.3] - 2026-12-01\n\nNo change to the site.\n"],
    ["an unknown section", "### Improved\n\n- Something.\n"],
    ["an empty section", "### Added\n\n### Fixed\n\n- A fix.\n"],
    ["a section without a list", "### Added\n\nA page.\n"],
    ["prose without the no-change line and no section", "A new check runs in CI.\n"],
    ["a no-change line beside a visible change", `No change to the site.\n\n${VISIBLE}`],
    // Review r1 (independent): an unknown heading right under an item, with no blank line between them.
    ["an unknown heading inside a section's block", "### Added\n\n- A page.\n### Improved\n- Other.\n"],
    // Review r1 (independent): Markdown would read this paragraph as part of the item above it.
    ["a paragraph inside a section", "### Added\n\n- A page.\n\nTrailing prose, not an item.\n"],
    // Review r1 (Sol): a release heading under an item would become a numbered entry with no Deployed line.
    ["a release heading inside a block", "### Added\n\n- A page.\n## [2026.12.05.3] - 2026-12-05\n"],
    ["a heading inside the opening prose", "No change to the site.\n# Notes\n"],
    ["an unindented line inside an item", "### Fixed\n\n- A fix.\nNot part of any item.\n"],
    ["a Deprecated section, which the site does not use", "### Deprecated\n\n- An old page.\n"],
  ])("refuses %s", (_, text) => {
    expect(() => parseFragment("bad.md", text)).toThrow(/bad\.md/);
  });

  test("an item may run on over indented lines", () => {
    const notes = parseFragment(
      "ok.md",
      "### Changed\n\n- The listing loads faster\n  on a phone.\n- The chart too.\n",
    );
    expect(combineNotes([notes])).toBe("### Changed\n\n- The listing loads faster\n  on a phone.\n- The chart too.");
  });
});

describe("reading the changelog", () => {
  test("lists the releases newest first, with each one's run attempt", () => {
    const { releases } = parseChangelog(CHANGELOG);
    expect(releases.map((r) => [r.version, r.date, r.run])).toStrictEqual([
      ["2026.12.01.2", "2026-12-01", { runId: 100, attempt: 1 }],
      ["2026.12.01.1", "2026-12-01", { runId: 99, attempt: 1 }],
    ]);
  });

  test("an older entry that links a run without an attempt counts as attempt 1", () => {
    const text = CHANGELOG.replace(`${RUNS}/99/attempts/1)`, `${RUNS}/99)`);
    expect(parseChangelog(text).releases[1]?.run).toStrictEqual({ runId: 99, attempt: 1 });
  });

  test("refuses a changelog with no Unreleased section", () => {
    expect(() => parseChangelog(CHANGELOG.replace("## [Unreleased]\n", ""))).toThrow(/Unreleased/);
  });

  test("refuses a numbered entry a pull request wrote before its deploy (no Deployed line)", () => {
    const text = CHANGELOG.replace(
      "## [2026.12.01.2]",
      "## [2026.12.01.3] - 2026-12-01\n\n### Added\n\n- Early.\n\n## [2026.12.01.2]",
    );
    expect(() => parseChangelog(text)).toThrow(/2026\.12\.01\.3.*Deployed/);
  });

  // Review r1 (Sol): an older entry without its Deployed line would still count towards N for its day.
  test("refuses an older numbered entry with no Deployed line", () => {
    const text = CHANGELOG.replace(`Deployed 09:00 IST ([run](${RUNS}/99/attempts/1)).\n\n`, "");
    expect(() => parseChangelog(text)).toThrow(/2026\.12\.01\.1.*Deployed/);
  });

  test("a legacy Deployed line with no run link is accepted, with no run", () => {
    const text = CHANGELOG.replace(`Deployed 09:00 IST ([run](${RUNS}/99/attempts/1)).`, "Deployed 09:00 IST.");
    expect(parseChangelog(text).releases[1]?.run).toBeNull();
  });

  test("refuses a heading whose date disagrees with its number", () => {
    expect(() =>
      parseChangelog(CHANGELOG.replace("## [2026.12.01.2] - 2026-12-01", "## [2026.12.01.2] - 2026-12-02")),
    ).toThrow(/2026\.12\.01\.2/);
  });
});

describe("planning releases from deploy runs", () => {
  test("nothing new deployed: no release", () => {
    expect(planReleases({ changelog: CHANGELOG, attempts: [LAST], mainCommits: MAIN, fragments: [] })).toStrictEqual(
      [],
    );
  });

  test("a merge that deployed takes the notes merged up to its commit, numbered after the day's last release", () => {
    const attempt = { runId: 101, attempt: 1, headSha: sha(3), deployedAt: "2026-12-01T06:00:00Z" };
    const [release, ...rest] = planReleases({
      changelog: CHANGELOG,
      attempts: [LAST, attempt],
      mainCommits: MAIN,
      fragments: [fragment("71-faster.md", sha(3), VISIBLE), fragment("72-later.md", sha(4), QUIET)],
    });
    expect(rest).toStrictEqual([]);
    expect(release?.version).toBe("2026.12.01.3");
    expect(release?.files).toStrictEqual(["71-faster.md"]);
    expect(release?.entry).toBe(
      `## [2026.12.01.3] - 2026-12-01\n\nDeployed 11:30 IST ([run](${RUNS}/101/attempts/1)).\n\n### Changed\n\n- The listing loads faster.\n`,
    );
    expect(release?.link).toBe("[2026.12.01.3]: https://github.com/anishbenji/carry-index/compare/aaaaaa2...aaaaaa3");
  });

  test("a deploy after midnight IST is the first release of the next day", () => {
    const attempt = { runId: 101, attempt: 1, headSha: sha(3), deployedAt: "2026-12-01T18:30:00Z" };
    const [release] = planReleases({
      changelog: CHANGELOG,
      attempts: [LAST, attempt],
      mainCommits: MAIN,
      fragments: [],
    });
    expect(release?.version).toBe("2026.12.02.1");
    expect(release?.entry).toContain("## [2026.12.02.1] - 2026-12-02\n\nDeployed 00:00 IST");
  });

  test("N counts every release that day, old and new, in the order they deployed", () => {
    const attempts = [
      { runId: 103, attempt: 1, headSha: sha(5), deployedAt: "2026-12-01T08:00:00Z" },
      LAST,
      { runId: 101, attempt: 1, headSha: sha(3), deployedAt: "2026-12-01T06:00:00Z" },
    ];
    const releases = planReleases({ changelog: CHANGELOG, attempts, mainCommits: MAIN, fragments: [] });
    expect(releases.map((r) => [r.version, r.attempt.runId])).toStrictEqual([
      ["2026.12.01.3", 101],
      ["2026.12.01.4", 103],
    ]);
  });

  test("a run that did not deploy has no release; its notes go to the next run that deploys its commit", () => {
    // Run 101 deployed MAIN[3]'s parent; MAIN[3]'s own run failed before the gate step and is not in `attempts`.
    const attempts = [
      LAST,
      { runId: 101, attempt: 1, headSha: sha(3), deployedAt: "2026-12-01T06:00:00Z" },
      { runId: 103, attempt: 1, headSha: sha(5), deployedAt: "2026-12-01T09:00:00Z" },
    ];
    const releases = planReleases({
      changelog: CHANGELOG,
      attempts,
      mainCommits: MAIN,
      fragments: [fragment("72-failed-run.md", sha(4), VISIBLE), fragment("73-next.md", sha(5), QUIET)],
    });
    expect(releases.map((r) => [r.version, r.files])).toStrictEqual([
      ["2026.12.01.3", []],
      ["2026.12.01.4", ["72-failed-run.md", "73-next.md"]],
    ]);
    expect(releases[0]?.entry).toContain("No change to the site.");
    expect(releases[1]?.link).toContain("/compare/aaaaaa3...aaaaaa5");
  });

  test("a re-run attempt that deployed links that attempt", () => {
    const attempt = { runId: 101, attempt: 2, headSha: sha(3), deployedAt: "2026-12-01T07:00:00Z" };
    const [release] = planReleases({
      changelog: CHANGELOG,
      attempts: [LAST, attempt],
      mainCommits: MAIN,
      fragments: [],
    });
    expect(release?.entry).toContain(`([run](${RUNS}/101/attempts/2))`);
  });

  test("a redeploy of the same commit (daily rebuild, re-run) says so and links its run", () => {
    const attempts = [
      LAST,
      { runId: 101, attempt: 1, headSha: sha(3), deployedAt: "2026-12-01T06:00:00Z" },
      { runId: 101, attempt: 2, headSha: sha(3), deployedAt: "2026-12-01T07:00:00Z" },
    ];
    const releases = planReleases({ changelog: CHANGELOG, attempts, mainCommits: MAIN, fragments: [] });
    expect(releases[1]?.entry).toBe(
      `## [2026.12.01.4] - 2026-12-01\n\nDeployed 12:30 IST ([run](${RUNS}/101/attempts/2)). A redeploy of the same commit as 2026.12.01.3; no change to the site.\n`,
    );
    expect(releases[1]?.link).toBe(`[2026.12.01.4]: ${RUNS}/101/attempts/2`);
  });

  test("attempts the changelog already records are not released again", () => {
    const text = CHANGELOG.replace(
      "## [2026.12.01.2]",
      `## [2026.12.01.3] - 2026-12-01\n\nDeployed 11:30 IST ([run](${RUNS}/101/attempts/1)).\n\nNo change to the site.\n\n## [2026.12.01.2]`,
    );
    const attempts = [LAST, { runId: 101, attempt: 1, headSha: sha(3), deployedAt: "2026-12-01T06:00:00Z" }];
    expect(planReleases({ changelog: text, attempts, mainCommits: MAIN, fragments: [] })).toStrictEqual([]);
  });

  test("notes not yet on main stay unreleased", () => {
    const attempt = { runId: 101, attempt: 1, headSha: sha(3), deployedAt: "2026-12-01T06:00:00Z" };
    const [release] = planReleases({
      changelog: CHANGELOG,
      attempts: [LAST, attempt],
      mainCommits: MAIN,
      fragments: [fragment("88-this-branch.md", null, QUIET)],
    });
    expect(release?.files).toStrictEqual([]);
  });

  test("lists the commits in a release that added no note", () => {
    const attempt = { runId: 101, attempt: 1, headSha: sha(4), deployedAt: "2026-12-01T06:00:00Z" };
    const [release] = planReleases({
      changelog: CHANGELOG,
      attempts: [LAST, attempt],
      mainCommits: MAIN,
      fragments: [fragment("72.md", sha(4), QUIET)],
    });
    expect(release?.unnoted).toStrictEqual([sha(3)]);
  });

  test("refuses when the fetched runs do not reach the last recorded release", () => {
    const attempt = { runId: 101, attempt: 1, headSha: sha(3), deployedAt: "2026-12-01T06:00:00Z" };
    expect(() => planReleases({ changelog: CHANGELOG, attempts: [attempt], mainCommits: MAIN, fragments: [] })).toThrow(
      /run 100 attempt 1/,
    );
  });

  test("refuses a deployed commit that is not on main", () => {
    const attempt = { runId: 101, attempt: 1, headSha: sha(99), deployedAt: "2026-12-01T06:00:00Z" };
    expect(() =>
      planReleases({ changelog: CHANGELOG, attempts: [LAST, attempt], mainCommits: MAIN, fragments: [] }),
    ).toThrow(/not on main/);
  });

  test("refuses a note whose commit already shipped in a recorded release", () => {
    expect(() =>
      planReleases({
        changelog: CHANGELOG,
        attempts: [LAST],
        mainCommits: MAIN,
        fragments: [fragment("70-stale.md", sha(2), QUIET)],
      }),
    ).toThrow(/70-stale\.md.*2026\.12\.01\.2/);
  });
});

describe("writing the releases into the changelog", () => {
  test("puts the entries under Unreleased, newest first, and moves the link references", () => {
    const attempts = [
      LAST,
      { runId: 101, attempt: 1, headSha: sha(3), deployedAt: "2026-12-01T06:00:00Z" },
      { runId: 102, attempt: 1, headSha: sha(4), deployedAt: "2026-12-01T07:00:00Z" },
    ];
    const releases = planReleases({
      changelog: CHANGELOG,
      attempts,
      mainCommits: MAIN,
      fragments: [fragment("71.md", sha(3), VISIBLE), fragment("72.md", sha(4), QUIET)],
    });
    const text = applyReleases(CHANGELOG, releases);
    expect(text).toContain(
      "Notes wait in docs/changes/.\n\n## [2026.12.01.4] - 2026-12-01\n\n" +
        `Deployed 12:30 IST ([run](${RUNS}/102/attempts/1)).\n\nNo change to the site. A new check runs in CI.\n\n` +
        "## [2026.12.01.3]",
    );
    expect(text).toContain(
      "[Unreleased]: https://github.com/anishbenji/carry-index/compare/aaaaaa4...main\n" +
        "[2026.12.01.4]: https://github.com/anishbenji/carry-index/compare/aaaaaa3...aaaaaa4\n" +
        "[2026.12.01.3]: https://github.com/anishbenji/carry-index/compare/aaaaaa2...aaaaaa3\n" +
        "[2026.12.01.2]:",
    );
    // The result reads back as a valid changelog whose last release is the newest attempt.
    expect(parseChangelog(text).releases[0]?.run).toStrictEqual({ runId: 102, attempt: 1 });
  });

  test("no releases leaves the text as it was", () => {
    expect(applyReleases(CHANGELOG, [])).toBe(CHANGELOG);
  });
});
