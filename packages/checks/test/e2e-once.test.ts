import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { Listing, OnceEntry } from "../src/e2e-once.ts";
import { onceProblems } from "../src/e2e-once.ts";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url).href);
const FOUR = ["desktop-light", "phone-light", "desktop-dark", "phone-dark"];

/** Lists the suite without starting a browser or the site. */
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
  it("runs each test in all four projects, but those tagged @once and approved in e2e/once.json", () => {
    const dir = mkdtempSync(join(tmpdir(), "cj-e2e-list-"));
    try {
      // The same config with every filter removed, so a test no project runs is still listed.
      const unfiltered = join(dir, "playwright.config.ts");
      writeFileSync(
        unfiltered,
        `import config from ${JSON.stringify(join(ROOT, "playwright.config.ts"))};
const open = ({ grep, grepInvert, testMatch, testIgnore, ...rest }) => rest;
export default { ...open(config), testDir: ${JSON.stringify(join(ROOT, "e2e"))}, projects: config.projects.map(open) };
`,
      );
      const approved = JSON.parse(readFileSync(join(ROOT, "e2e/once.json"), "utf8")) as OnceEntry[];
      expect(onceProblems(list(unfiltered), list(join(ROOT, "playwright.config.ts")), approved)).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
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
  const entry = (title: string): OnceEntry => ({ file: "a.spec.ts", title, reason: "r", proof: "p" });
  const every = listing({ title: "plain" }, { title: "single", tags: ["once"] });
  const run = listing({ title: "plain" }, { title: "single", tags: ["once"], projects: ["desktop-light"] });

  it("accepts an approved @once test that runs in desktop light only", () => {
    expect(onceProblems(every, run, [entry("single")])).toEqual([]);
  });

  it("refuses an @once tag the list does not approve", () => {
    expect(onceProblems(every, run, [])).toEqual(["tagged @once, but not in e2e/once.json: a.spec.ts › single"]);
  });

  it("refuses an approved test that is missing or not tagged", () => {
    expect(onceProblems(every, run, [entry("single"), entry("plain"), entry("gone")])).toEqual([
      "in e2e/once.json, but no test tagged @once: a.spec.ts › plain",
      "in e2e/once.json, but no test tagged @once: a.spec.ts › gone",
    ]);
  });

  it("refuses a test that runs in the wrong projects, or in none", () => {
    const wrong = listing({ title: "single", tags: ["once"] });
    expect(onceProblems(every, wrong, [entry("single")])).toEqual([
      "runs in no project, not desktop-light, phone-light, desktop-dark, phone-dark: a.spec.ts › plain",
      "runs in desktop-light, phone-light, desktop-dark, phone-dark, not desktop-light: a.spec.ts › single",
    ]);
  });

  it("refuses a test only the config's own run lists", () => {
    const more = listing({ title: "plain" }, { title: "extra", tags: ["once"], projects: ["desktop-light"] });
    expect(onceProblems(listing({ title: "plain" }), more, [])).toEqual([
      "runs, but is not listed with the config's filters removed: a.spec.ts › extra",
    ]);
  });

  it("refuses any other tag, an entry without a proof or listed twice, and an empty suite", () => {
    const other = listing({ title: "plain", tags: ["light"] });
    expect(onceProblems(other, other, [])).toEqual(["unknown tag @light: a.spec.ts › plain"]);
    expect(onceProblems(every, run, [{ ...entry("single"), proof: " " }, entry("single")])).toEqual([
      "no reason or proof in e2e/once.json: a.spec.ts › single",
      "listed twice in e2e/once.json: a.spec.ts › single",
    ]);
    expect(onceProblems({ suites: [] }, { suites: [] }, [])).toEqual(["no tests were listed"]);
  });
});
