/**
 * The release step end to end, on a scratch repository and a fake GitHub (security review r2, Sol). Three rules: every
 * input comes from one commit, resolved once; everything is checked before the first write; and anything the inputs
 * cannot vouch for stops the step.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { noteNames, release } from "../src/changelog-cli.ts";
import type { GitHub } from "../src/changelog-github.ts";
import type { TempDir } from "./helpers.ts";
import { tempDir, writeTree } from "./helpers.ts";

const RUNS = "https://github.com/anishbenji/carry-index/actions/runs";
const ACTIONS = "repos/anishbenji/carry-index/actions";
const LISTING = `${ACTIONS}/workflows/deploy-public.yml/runs?branch=main&created=>=2026-10-31&per_page=100`;

const CHANGELOG = `# Changelog

## [Unreleased]

Notes wait in docs/changes/.

## [2026.12.01.1] - 2026-12-01

Deployed 09:00 IST ([run](${RUNS}/100/attempts/1)).

No change to the site.

[Unreleased]: https://github.com/anishbenji/carry-index/compare/aaaaaaa...main
[2026.12.01.1]: ${RUNS}/100/attempts/1
`;
const NOTE = "### Changed\n\n- The listing loads faster.\n";

let dir: TempDir | undefined;
afterEach(() => dir?.cleanup());

/**
 * A scratch repository: `main` has the changelog (its last release, run 100, deployed the first commit) and then a
 * commit adding one note, which run 101 deployed. A synthetic identity, isolated from the user's git config.
 */
function scratch(note = "71-a.md") {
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
  const commit = (files: Record<string, string>): string => {
    writeTree(root, files);
    git("add", ".");
    git("commit", "-q", "-m", "change");
    return git("rev-parse", "HEAD");
  };
  git("init", "-q", "-b", "main");
  const first = commit({ "CHANGELOG.md": CHANGELOG, "docs/changes/README.md": "# Notes\n" });
  const second = commit({ [`docs/changes/${note}`]: NOTE });
  return { root, git, commit, first, second };
}

const run = (id: number, head: string, updated: string) => ({
  id,
  run_attempt: 1,
  head_sha: head,
  created_at: "2026-12-01T03:00:00Z",
  updated_at: updated,
});

const jobs = (completed: string) => ({
  jobs: [
    {
      name: "deploy",
      run_attempt: 1,
      steps: [{ name: "Deploy through the gate (seal)", conclusion: "success", completed_at: completed }],
    },
  ],
});

/** A fake GitHub: run 100 (the recorded release) and the runs in `newer`, as [id, head (read when listed), finish]. */
function fakeGitHub(
  first: string,
  newer: [number, string | (() => string), string][],
  onFirstRequest = (): void => {},
): GitHub {
  let count = 0;
  const routes: Record<string, unknown> = {
    [`${ACTIONS}/runs/100`]: run(100, first, "2026-12-01T03:40:00Z"),
    [`${ACTIONS}/runs/100/attempts/1/jobs?per_page=100`]: jobs("2026-12-01T03:30:00Z"),
  };
  for (const [id, , at] of newer) routes[`${ACTIONS}/runs/${id}/attempts/1/jobs?per_page=100`] = jobs(at);
  const listing = () => [
    ...newer.map(([id, head]) => run(id, typeof head === "string" ? head : head(), "2026-12-01T06:00:00Z")),
    run(100, first, "2026-12-01T03:40:00Z"),
  ];
  return {
    get(path) {
      if (count++ === 0) onFirstRequest();
      if (!(path in routes)) throw new Error(`fake GitHub: no ${path}`);
      return routes[path];
    },
    pages(path) {
      count++;
      if (path !== LISTING) throw new Error(`fake GitHub: no ${path}`);
      const runs = listing();
      return [{ total_count: runs.length, workflow_runs: runs }];
    },
    requests: () => count,
  };
}

async function releaseIn(root: string, argv: string[], github: GitHub): Promise<string[]> {
  const lines: string[] = [];
  await release(argv, { root, github: () => github, log: (line) => lines.push(line) });
  return lines;
}

describe("a release", () => {
  test("writes the new release and deletes the note it folded in", async () => {
    const { root, first, second } = scratch();
    await releaseIn(root, ["--ref", "main"], fakeGitHub(first, [[101, second, "2026-12-01T04:30:00Z"]]));
    const text = readFileSync(join(root, "CHANGELOG.md"), "utf8");
    expect(text).toContain(`## [2026.12.01.2] - 2026-12-01\n\nDeployed 10:00 IST ([run](${RUNS}/101/attempts/1)).`);
    expect(text).toContain("- The listing loads faster.");
    expect(existsSync(join(root, "docs/changes/71-a.md"))).toBe(false);
  });
});

describe("one commit, resolved once (review r2: P1, P2 ref, P2 names)", () => {
  // P1: a fetch while the step waits on GitHub moves the ref to a commit whose note was never read.
  test("a ref that moves during the run does not change the history read", async () => {
    const { root, first, second, commit } = scratch();
    let third = "";
    // Run 102 deployed the commit that arrived mid-run; the step must not record it from a history its notes miss.
    const github = fakeGitHub(
      first,
      [
        [101, second, "2026-12-01T04:30:00Z"],
        [102, () => third, "2026-12-01T05:30:00Z"],
      ],
      () => {
        third = commit({ "docs/changes/72-b.md": NOTE });
      },
    );
    await expect(releaseIn(root, ["--dry-run", "--ref", "main"], github)).rejects.toThrow(/not on main/);
  });

  test("refuses to write when the checkout changes while the step waits on GitHub", async () => {
    const { root, first, second } = scratch();
    const edited = `${CHANGELOG}\nEdited meanwhile.\n`;
    const github = fakeGitHub(first, [[101, second, "2026-12-01T04:30:00Z"]], () => {
      writeFileSync(join(root, "CHANGELOG.md"), edited);
    });
    await expect(releaseIn(root, ["--ref", "main"], github)).rejects.toThrow(/uncommitted changes/);
    expect(readFileSync(join(root, "CHANGELOG.md"), "utf8")).toBe(edited);
  });

  // P2: git parses a ref that looks like an option, and --output opens its file before anything fails.
  test("refuses a ref that starts with a dash, before git sees it", async () => {
    const { root, first } = scratch();
    const before = readdirSync(root).sort();
    await expect(
      releaseIn(root, ["--preview", `--ref=--output=${join(root, "pwned")}`], fakeGitHub(first, [])),
    ).rejects.toThrow(/--output/);
    expect(readdirSync(root).sort()).toStrictEqual(before);
  });

  test("refuses a ref that names no commit", async () => {
    const { root, first } = scratch();
    await expect(releaseIn(root, ["--preview", "--ref", "no-such-branch"], fakeGitHub(first, []))).rejects.toThrow(
      /no-such-branch/,
    );
  });
});

// Review r3 (Sol): a note name that is not plain ASCII can decode lossily, collide with another, or (with a newline)
// forge a line in the step's output. Note names are held to one ASCII pattern instead, checked on the raw bytes.
describe("note names (review r3: P2 bytes, P3 newline)", () => {
  test.each([
    ["a newline", "71-a\nb.md", String.raw`"71-a\nb.md"`],
    ["a non-ASCII letter", "71-café.md", String.raw`"71-caf\xc3\xa9.md"`],
    ["an uppercase letter", "71-A.md", `"71-A.md"`],
    ["a space", "71 a.md", `"71 a.md"`],
    ["a folder", "nested/71-a.md", `"nested"`],
  ])("refuses the whole release over a name with %s, naming it escaped", async (_, name, shown) => {
    const { root, first } = scratch(name);
    const refusal = releaseIn(root, ["--preview", "--ref", "main"], fakeGitHub(first, []));
    await expect(refusal).rejects.toThrow(shown);
  });

  test("reads a note whose name fits the pattern", async () => {
    const { root, first } = scratch("88-changelog-unreleased.md");
    const lines = await releaseIn(root, ["--preview", "--ref", "main"], fakeGitHub(first, []));
    expect(lines).toStrictEqual(["### Changed\n\n- The listing loads faster."]);
  });

  // macOS will not store a name that is not valid UTF-8, so the raw listing is given directly.
  test("refuses a name with a byte that is not valid UTF-8, before decoding it", () => {
    const record = `100644 blob ${"0".repeat(40)}\tdocs/changes/71-`;
    const raw = Buffer.concat([Buffer.from(record), Buffer.from([0xff]), Buffer.from(".md\0")]);
    expect(() => noteNames(raw)).toThrow(String.raw`"71-\xff.md"`);
  });

  // Opus r4: listing names only dropped each entry's type, so a folder or symlink named like a note was read as one.
  test("refuses a folder named like a note", async () => {
    const { root, commit, first } = scratch();
    commit({ "docs/changes/72-b.md/notes": NOTE });
    await expect(releaseIn(root, ["--preview", "--ref", "main"], fakeGitHub(first, []))).rejects.toThrow(
      `"72-b.md", which is not a note name`,
    );
  });

  test("refuses a symlink named like a note, whatever core.symlinks says", async () => {
    const { root, git, first } = scratch();
    writeFileSync(join(root, "target"), "No change to the site.\n");
    const blob = git("hash-object", "-w", "target");
    git("update-index", "--add", "--cacheinfo", `120000,${blob},docs/changes/72-b.md`);
    git("commit", "-q", "-m", "link");
    await expect(releaseIn(root, ["--preview", "--ref", "main"], fakeGitHub(first, []))).rejects.toThrow(
      `"72-b.md", which is not a note name`,
    );
  });
});

describe("everything checked before the first write (review r2: P2 sparse)", () => {
  test("refuses, writing nothing, when a note to delete is not in the working tree", async () => {
    const { root, git, first, second } = scratch();
    git("sparse-checkout", "set", "--no-cone", "/CHANGELOG.md");
    expect(existsSync(join(root, "docs/changes/71-a.md"))).toBe(false);
    const github = fakeGitHub(first, [[101, second, "2026-12-01T04:30:00Z"]]);
    await expect(releaseIn(root, ["--ref", "main"], github)).rejects.toThrow(/docs\/changes\/71-a\.md/);
    expect(readFileSync(join(root, "CHANGELOG.md"), "utf8")).toBe(CHANGELOG);
  });
});
