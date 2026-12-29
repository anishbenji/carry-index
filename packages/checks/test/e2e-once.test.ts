import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { Listing, OnceEntry, SetupTag } from "../src/e2e-once.ts";
import { onceProblems } from "../src/e2e-once.ts";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url).href);
const FOUR = ["desktop-light", "phone-light", "desktop-dark", "phone-dark"];

function list(config: string): Listing {
  const result = spawnSync(
    join(ROOT, "node_modules/.bin/playwright"),
    ["test", "--list", "--reporter=json", "--config", config],
    { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  expect(result.status, result.stderr + result.stdout.slice(0, 2000)).toBe(0);
  return JSON.parse(result.stdout) as Listing;
}

// Both tests below read this listing, which takes seconds to make, so it is made once.
let mainListing: Listing | undefined;
const listMain = (): Listing => {
  mainListing ??= list(join(ROOT, "playwright.config.ts"));
  return mainListing;
};

describe("the end-to-end suite", () => {
  it("lists the synthetic specs only in the evidence suite", () => {
    const main = listMain();
    expect(main.suites.map((suite) => suite.file)).not.toContainEqual(expect.stringMatching(/^evidence\//));
    const evidence = list(join(ROOT, "e2e/evidence/playwright.config.ts"));
    expect(evidence.suites.map((suite) => suite.file).sort((a, b) => a.localeCompare(b))).toEqual([
      "chart-link.spec.ts",
      "combined.spec.ts",
      "numbered-performance.spec.ts",
      "numbered.spec.ts",
      "scroll-up.spec.ts",
    ]);
  }, 60_000);

  it("runs each test in all four projects, or the projects approved for its setup tag in e2e/once.json", () => {
    const dir = mkdtempSync(join(tmpdir(), "cj-e2e-list-"));
    try {
      const unfiltered = join(dir, "playwright.config.ts");
      writeFileSync(
        unfiltered,
        `import config from ${JSON.stringify(join(ROOT, "playwright.config.ts"))};
const open = ({ grep, grepInvert, testMatch, testIgnore, ...rest }) => rest;
export default { ...open(config), testIgnore: ["**/evidence/**"], testDir: ${JSON.stringify(join(ROOT, "e2e"))}, globalSetup: ${JSON.stringify(join(ROOT, "e2e/global-setup.ts"))}, projects: config.projects.map(open) };
`,
      );
      const approved = JSON.parse(readFileSync(join(ROOT, "e2e/once.json"), "utf8")) as OnceEntry[];
      expect(onceProblems(list(unfiltered), listMain(), approved)).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});

describe("onceProblems", () => {
  const listing = (
    ...tests: Array<{ title: string; tags?: string[]; projects?: string[]; line?: number; column?: number }>
  ): Listing => ({
    suites: [
      {
        title: "a.spec.ts",
        file: "a.spec.ts",
        specs: tests.map(({ title, tags = [], projects = FOUR, line = 1, column = 3 }) => ({
          title,
          file: "a.spec.ts",
          line,
          column,
          tags,
          tests: projects.map((projectName) => ({ projectName })),
        })),
      },
    ],
  });
  const entry = (title: string, tag: SetupTag = "once"): OnceEntry => ({
    file: "a.spec.ts",
    title,
    tag,
    reason: "r",
    proof: "p",
  });
  const every = listing(
    { title: "plain" },
    { title: "single", tags: ["once"] },
    { title: "both-widths", tags: ["light"] },
    { title: "both-themes", tags: ["desktop"] },
    { title: "phone-only", tags: ["phone-light"] },
  );
  const run = listing(
    { title: "plain" },
    { title: "single", tags: ["once"], projects: ["desktop-light"] },
    { title: "both-widths", tags: ["light"], projects: ["desktop-light", "phone-light"] },
    { title: "both-themes", tags: ["desktop"], projects: ["desktop-light", "desktop-dark"] },
    { title: "phone-only", tags: ["phone-light"], projects: ["phone-light"] },
  );
  const approvedAll = [
    entry("single", "once"),
    entry("both-widths", "light"),
    entry("both-themes", "desktop"),
    entry("phone-only", "phone-light"),
  ];

  it("accepts approved @once, @light, @desktop and @phone-light tests running in their exact projects", () => {
    expect(onceProblems(every, run, approvedAll)).toEqual([]);
  });

  it("refuses any setup tag the list does not approve", () => {
    expect(onceProblems(every, run, [])).toEqual([
      "tagged @once, but not in e2e/once.json: a.spec.ts › single",
      "tagged @light, but not in e2e/once.json: a.spec.ts › both-widths",
      "tagged @desktop, but not in e2e/once.json: a.spec.ts › both-themes",
      "tagged @phone-light, but not in e2e/once.json: a.spec.ts › phone-only",
    ]);
  });

  it("refuses an approved test that is missing, untagged or tagged differently", () => {
    expect(
      onceProblems(every, run, [
        entry("single", "light"),
        entry("both-widths", "light"),
        entry("both-themes", "desktop"),
        entry("phone-only", "phone-light"),
        entry("plain", "once"),
        entry("gone", "once"),
      ]),
    ).toEqual([
      "in e2e/once.json as @light, but test is tagged @once: a.spec.ts › single",
      "in e2e/once.json as @once, but no test has that tag: a.spec.ts › plain",
      "in e2e/once.json as @once, but no test has that tag: a.spec.ts › gone",
    ]);
  });

  it("refuses a test that runs in the wrong projects, or in none", () => {
    const wrong = listing(
      { title: "single", tags: ["once"] },
      { title: "both-widths", tags: ["light"], projects: ["desktop-light"] },
      { title: "both-themes", tags: ["desktop"], projects: ["desktop-light", "phone-light"] },
      { title: "phone-only", tags: ["phone-light"], projects: ["desktop-light"] },
    );
    expect(onceProblems(every, wrong, approvedAll)).toEqual([
      "runs in no project, not desktop-light, phone-light, desktop-dark, phone-dark: a.spec.ts › plain",
      "runs in desktop-light, phone-light, desktop-dark, phone-dark, not desktop-light: a.spec.ts › single",
      "runs in desktop-light, not desktop-light, phone-light: a.spec.ts › both-widths",
      "runs in desktop-light, phone-light, not desktop-light, desktop-dark: a.spec.ts › both-themes",
      "runs in desktop-light, not phone-light: a.spec.ts › phone-only",
    ]);
  });

  it("refuses a test only the config's own run lists", () => {
    const more = listing({ title: "plain" }, { title: "extra", tags: ["once"], projects: ["desktop-light"] });
    expect(onceProblems(listing({ title: "plain" }), more, [])).toEqual([
      "runs, but is not listed with the config's filters removed: a.spec.ts › extra",
    ]);
  });

  it("refuses unknown tags, multiple setup tags, missing proof, duplicates and an empty suite", () => {
    const badTags = listing(
      { title: "unknown", tags: ["mobile"] },
      { title: "double", tags: ["once", "light"], projects: ["desktop-light"] },
    );
    expect(onceProblems(badTags, badTags, [])).toEqual([
      "unknown tag @mobile: a.spec.ts › unknown",
      "more than one setup tag (@once, @light): a.spec.ts › double",
    ]);
    expect(
      onceProblems(every, run, [
        { ...entry("single", "once"), proof: " " },
        entry("single", "once"),
        entry("both-widths", "light"),
        entry("both-themes", "desktop"),
        entry("phone-only", "phone-light"),
      ]),
    ).toEqual([
      "no reason or proof in e2e/once.json: a.spec.ts › single",
      "listed twice in e2e/once.json: a.spec.ts › single",
    ]);
    expect(onceProblems({ suites: [] }, { suites: [] }, [])).toEqual(["no tests were listed"]);
  });

  describe("a test in parts", () => {
    const LIGHT = ["desktop-light"];
    const part = (n: number | string, of: number | string, tags = ["once"], projects = LIGHT) => ({
      title: `walk (part ${n} of ${of})`,
      tags,
      projects,
    });
    const walk = [entry("walk (part N of M)")];
    const problems = (...tests: Parameters<typeof listing>) => onceProblems(listing(...tests), listing(...tests), walk);
    const parts = (has: string) =>
      `not parts 1 to M of one M, once each: a.spec.ts › walk (part N of M), which has ${has}`;

    it("needs one entry, whatever the number of parts", () => {
      expect(problems(part(1, 1))).toEqual([]);
      expect(problems(part(1, 3), part(2, 3), part(3, 3))).toEqual([]);
    });

    it("refuses a missing part, a doubled part, one too many and a different M", () => {
      expect(problems(part(1, 3), part(3, 3))).toEqual([parts("1 of 3, 3 of 3")]);
      expect(problems(part(1, 2), part(1, 2), part(2, 2))).toEqual(["listed twice: a.spec.ts › walk (part 1 of 2)"]);
      expect(problems(part(1, 2), part(2, 2), part(3, 2))).toEqual([parts("1 of 2, 2 of 2, 3 of 2")]);
      expect(problems(part(1, 2), part(3, 2))).toEqual([parts("1 of 2, 3 of 2")]);
      expect(problems(part(1, 2), part(2, 3))).toEqual([parts("1 of 2, 2 of 3")]);
    });

    it("refuses a part with another tag, or none", () => {
      expect(problems(part(1, 2), part(2, 2, ["light"], ["desktop-light", "phone-light"]))).toEqual([
        "in e2e/once.json as @once, but test is tagged @light: a.spec.ts › walk (part 2 of 2)",
        "parts with different tags: a.spec.ts › walk (part N of M)",
      ]);
      expect(problems(part(1, 2), part(2, 2, [], FOUR))).toEqual([
        "parts with different tags: a.spec.ts › walk (part N of M)",
      ]);
    });

    it("refuses a part that runs in other projects, or in none", () => {
      expect(problems(part(1, 2), part(2, 2, ["once"], ["phone-light"]))).toEqual([
        "runs in phone-light, not desktop-light: a.spec.ts › walk (part 2 of 2)",
      ]);
      expect(onceProblems(listing(part(1, 2), part(2, 2)), listing(part(1, 2)), walk)).toEqual([
        "runs in no project, not desktop-light: a.spec.ts › walk (part 2 of 2)",
      ]);
    });

    it("lets no test go without its own entry by calling itself a part", () => {
      const other = (title: string) => ({ title, tags: ["once"], projects: LIGHT });
      const missing = (title: string) => `tagged @once, but not in e2e/once.json: a.spec.ts › ${title}`;
      expect(problems(part(1, 1), other("other (part 1 of 1)"))).toEqual([missing("other (part N of M)")]);
      expect(problems(part(1, 1), other("walk"))).toEqual([missing("walk")]);
      expect(problems(part(1, 1), other("walk (part 1 of 1) again"))).toEqual([missing("walk (part 1 of 1) again")]);
      expect(problems(part(1, 1), part("01", 1))).toEqual([missing("walk (part 01 of 1)")]);
      expect(problems(part(1, 1), part(2, 2))).toEqual([parts("1 of 1, 2 of 2")]);
      expect(problems(part(1, 1), part("N", "M"))).toEqual([parts("1 of 1, N of M")]);
      const single = listing(other("walk"));
      expect(onceProblems(single, single, walk)).toEqual([
        "in e2e/once.json as @once, but no test has that tag: a.spec.ts › walk (part N of M)",
        missing("walk"),
      ]);
      const numbered = listing(part(1, 1));
      expect(onceProblems(numbered, numbered, [entry("walk (part 1 of 1)")])).toEqual([
        "in e2e/once.json as @once, but no test has that tag: a.spec.ts › walk (part 1 of 1)",
        missing("walk (part N of M)"),
      ]);
    });

    it("refuses a part declared elsewhere, though the parts are numbered to include it", () => {
      const from = (places: string) => `parts from more than one test: a.spec.ts › walk (part N of M), at ${places}`;
      expect(problems(part(1, 3), part(2, 3), { ...part(3, 3), line: 9 })).toEqual([from("1:3, 9:3")]);
      expect(problems(part(1, 3), part(2, 3), { ...part(3, 3), column: 32 })).toEqual([from("1:3, 1:32")]);
    });

    it("checks the parts of an untagged test too", () => {
      expect(onceProblems(listing(part(1, 2, [], FOUR)), listing(part(1, 2, [], FOUR)), [])).toEqual([parts("1 of 2")]);
    });
  });
});
