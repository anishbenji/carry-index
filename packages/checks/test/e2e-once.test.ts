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

describe("the end-to-end suite", () => {
  it("lists the synthetic specs only in the evidence suite", () => {
    const main = list(join(ROOT, "playwright.config.ts"));
    expect(main.suites.map((suite) => suite.file)).not.toContainEqual(expect.stringMatching(/^evidence\//));
    const evidence = list(join(ROOT, "e2e/evidence/playwright.config.ts"));
    expect(evidence.suites.map((suite) => suite.file).sort((a, b) => a.localeCompare(b))).toEqual([
      "card-drawings-size.spec.ts",
      "chart-link.spec.ts",
      "combined.spec.ts",
      "large-list.spec.ts",
      "numbered-performance.spec.ts",
      "numbered.spec.ts",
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
      expect(onceProblems(list(unfiltered), list(join(ROOT, "playwright.config.ts")), approved)).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});

describe("bagParts", () => {
  it.each([2, 4, 6, 12])("deals every drawn bag into exactly one of %i parts", async (count) => {
    // By path: neither folder is one of this package's TypeScript references.
    const { DRAWINGS }: { DRAWINGS: Record<string, string> } = await import(join(ROOT, "apps/web/src/drawings.ts"));
    const { bagParts }: { bagParts: (count: number) => Array<{ name: string; bags: Array<[string, string]> }> } =
      await import(join(ROOT, "e2e/bag-parts.ts"));
    const parts = bagParts(count);
    expect(parts.map(({ name }) => name)).toEqual(Array.from({ length: count }, (_, n) => `part ${n + 1} of ${count}`));
    const byName = (a: string[], b: string[]) => String(a[0]).localeCompare(String(b[0]));
    expect(parts.flatMap(({ bags }) => bags).sort(byName)).toEqual(Object.entries(DRAWINGS).sort(byName));
  });
});

describe("onceProblems", () => {
  const listing = (...tests: Array<{ title: string; tags?: string[]; projects?: string[] }>): Listing => ({
    suites: [
      {
        title: "a.spec.ts",
        file: "a.spec.ts",
        specs: tests.map(({ title, tags = [], projects = FOUR }) => ({
          title,
          file: "a.spec.ts",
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
});
