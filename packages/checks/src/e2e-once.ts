/** A test as `playwright test --list --reporter=json` gives it: one entry per project it runs in. */
interface ListedSpec {
  title: string;
  file: string;
  line: number;
  column: number;
  tags: string[];
  tests: Array<{ projectName: string }>;
}
interface ListedSuite {
  title: string;
  file: string;
  specs?: ListedSpec[];
  suites?: ListedSuite[];
}
export interface Listing {
  suites: ListedSuite[];
}

/** Setup tags that restrict which Playwright projects a test runs in. */
export type SetupTag = "once" | "light" | "desktop" | "phone-light";

/** An entry of `e2e/once.json`. A test in parts has one, titled "… (part N of M)", so new bags never change the list. */
export interface OnceEntry {
  file: string;
  title: string;
  tag: SetupTag;
  reason: string;
  proof: string;
}

const ALL = ["desktop-light", "phone-light", "desktop-dark", "phone-dark"];
const PROJECTS_BY_TAG: Record<SetupTag, readonly string[]> = {
  once: ["desktop-light"],
  light: ["desktop-light", "phone-light"],
  desktop: ["desktop-light", "desktop-dark"],
  "phone-light": ["phone-light"],
};
const isSetupTag = (tag: string): tag is SetupTag => Object.hasOwn(PROJECTS_BY_TAG, tag);

/** The end of a part's title, `(part 2 of 8)`. */
const PART = /\(part ([1-9]\d*) of ([1-9]\d*)\)$/;
const ANY_PART = "(part N of M)";
/** The name `e2e/once.json` lists a test under. */
const listedName = (name: string): string => name.replace(PART, ANY_PART);

interface ListedTest {
  tags: Set<string>;
  projects: Set<string>;
  /** Where it is declared, as line:column: every part of one test comes from one place. */
  place: string;
  /** Whether two tests of this name run in one project. */
  twice: boolean;
}

/** Every listed test, by file and full title, with its tags and the projects it runs in. */
function testsOf(listing: Listing): Map<string, ListedTest> {
  const tests = new Map<string, ListedTest>();
  const walk = (suite: ListedSuite, titles: string[]): void => {
    for (const spec of suite.specs ?? []) {
      const key = [spec.file, ...titles, spec.title].join(" › ");
      const place = `${spec.line}:${spec.column}`;
      const test = tests.get(key) ?? { tags: new Set(), projects: new Set(), place, twice: false };
      for (const tag of spec.tags) test.tags.add(tag.replace(/^@/, ""));
      for (const { projectName } of spec.tests) {
        test.twice ||= test.projects.has(projectName);
        test.projects.add(projectName);
      }
      tests.set(key, test);
    }
    for (const child of suite.suites ?? []) walk(child, [...titles, child.title]);
  };
  // A top-level suite is a file, whose title is its name.
  for (const file of listing.suites) walk(file, []);
  return tests;
}

/**
 * What is wrong with the setup tags (`@once`, `@light`, `@desktop`, `@phone-light`). `every` lists the suite with the
 * config's filters removed, `run` as the config runs it, and `approved` is `e2e/once.json`. A tagged test must be
 * approved for that exact tag and run only in its projects; every untagged test must run in all four projects. Tests
 * that differ only in "(part N of M)" are one test in parts: all M must be there, from one place, with the same tags.
 */
export function onceProblems(every: Listing, run: Listing, approved: readonly OnceEntry[]): string[] {
  const problems: string[] = [];
  const all = testsOf(every);
  const running = testsOf(run);
  if (all.size === 0) problems.push("no tests were listed");
  const byListedName = new Map<string, string[]>();
  for (const name of all.keys()) {
    byListedName.set(listedName(name), [...(byListedName.get(listedName(name)) ?? []), name]);
  }
  const names = approved.map(({ file, title }) => `${file} › ${title}`);
  const approvedByName = new Map<string, OnceEntry>();
  for (const [i, entry] of approved.entries()) {
    const name = names[i] as string;
    if (names.indexOf(name) !== i) {
      problems.push(`listed twice in e2e/once.json: ${name}`);
      continue;
    }
    approvedByName.set(name, entry);
    if (!entry.reason?.trim() || !entry.proof?.trim()) problems.push(`no reason or proof in e2e/once.json: ${name}`);
    if (!isSetupTag(entry.tag)) {
      problems.push(`unknown tag @${String(entry.tag)} in e2e/once.json: ${name}`);
      continue;
    }
    const found = (byListedName.get(name) ?? []).map((test) => ({
      test,
      setupTags: [...(all.get(test)?.tags ?? [])].filter(isSetupTag),
    }));
    if (found.every(({ setupTags }) => setupTags.length === 0)) {
      problems.push(`in e2e/once.json as @${entry.tag}, but no test has that tag: ${name}`);
    }
    for (const { test, setupTags } of found) {
      if (setupTags.length === 1 && setupTags[0] !== entry.tag) {
        problems.push(`in e2e/once.json as @${entry.tag}, but test is tagged @${setupTags[0]}: ${test}`);
      }
    }
  }
  for (const [name, tests] of byListedName) {
    if (!name.endsWith(ANY_PART)) continue;
    const parts = tests.map((test) => PART.exec(test));
    const numbers = new Set(parts.map((part) => Number(part?.[1])));
    const whole = parts.every((part) => Number(part?.[1]) <= tests.length && Number(part?.[2]) === tests.length);
    if (!whole || numbers.size !== tests.length) {
      const has = parts.map((part) => (part ? `${part[1]} of ${part[2]}` : "N of M")).join(", ");
      problems.push(`not parts 1 to M of one M, once each: ${name}, which has ${has}`);
    }
    const tags = tests.map((test) => [...(all.get(test)?.tags ?? [])].join(" "));
    if (new Set(tags).size > 1) problems.push(`parts with different tags: ${name}`);
    const places = new Set(tests.map((test) => all.get(test)?.place));
    if (places.size > 1) problems.push(`parts from more than one test: ${name}, at ${[...places].join(", ")}`);
  }
  for (const [name, { tags, twice }] of all) {
    if (twice) problems.push(`listed twice: ${name}`);
    const unknown = [...tags].filter((tag) => !isSetupTag(tag));
    for (const tag of unknown) problems.push(`unknown tag @${tag}: ${name}`);
    const setupTags = [...tags].filter(isSetupTag);
    if (setupTags.length > 1) {
      problems.push(`more than one setup tag (${setupTags.map((t) => `@${t}`).join(", ")}): ${name}`);
      continue;
    }
    const tag = setupTags[0];
    if (tag && !approvedByName.has(listedName(name))) {
      problems.push(`tagged @${tag}, but not in e2e/once.json: ${listedName(name)}`);
    }
    const projects = running.get(name)?.projects ?? new Set<string>();
    const expected = tag ? PROJECTS_BY_TAG[tag] : ALL;
    if (projects.size !== expected.length || !expected.every((project) => projects.has(project))) {
      problems.push(`runs in ${[...projects].join(", ") || "no project"}, not ${expected.join(", ")}: ${name}`);
    }
  }
  for (const name of running.keys()) {
    if (!all.has(name)) problems.push(`runs, but is not listed with the config's filters removed: ${name}`);
  }
  // The parts of one test can share a problem.
  return [...new Set(problems)];
}
