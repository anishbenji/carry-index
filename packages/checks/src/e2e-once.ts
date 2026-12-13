/** A test as `playwright test --list --reporter=json` gives it: one entry per project it runs in. */
interface ListedSpec {
  title: string;
  file: string;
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

/** An entry of `e2e/once.json`. */
export interface OnceEntry {
  file: string;
  title: string;
  reason: string;
  proof: string;
}

const ALL = ["desktop-light", "phone-light", "desktop-dark", "phone-dark"];
const ONCE = ["desktop-light"];

/** Every listed test, by file and full title, with its tags and the projects it runs in. */
function testsOf(listing: Listing): Map<string, { tags: Set<string>; projects: Set<string> }> {
  const tests = new Map<string, { tags: Set<string>; projects: Set<string> }>();
  const walk = (suite: ListedSuite, titles: string[]): void => {
    for (const spec of suite.specs ?? []) {
      const key = [spec.file, ...titles, spec.title].join(" › ");
      const test = tests.get(key) ?? { tags: new Set(), projects: new Set() };
      for (const tag of spec.tags) test.tags.add(tag.replace(/^@/, ""));
      for (const { projectName } of spec.tests) test.projects.add(projectName);
      tests.set(key, test);
    }
    for (const child of suite.suites ?? []) walk(child, [...titles, child.title]);
  };
  // A top-level suite is a file, whose title is its name.
  for (const file of listing.suites) walk(file, []);
  return tests;
}

/**
 * What is wrong with the `@once` tags. `every` lists the suite with the config's filters removed, `run` as the config
 * runs it, and `approved` is `e2e/once.json`. A tagged test must be approved and run in desktop light only; every other
 * test must run in all four projects.
 */
export function onceProblems(every: Listing, run: Listing, approved: readonly OnceEntry[]): string[] {
  const problems: string[] = [];
  const all = testsOf(every);
  const running = testsOf(run);
  if (all.size === 0) problems.push("no tests were listed");
  const names = approved.map(({ file, title }) => `${file} › ${title}`);
  for (const [i, entry] of approved.entries()) {
    const name = names[i] as string;
    if (names.indexOf(name) !== i) problems.push(`listed twice in e2e/once.json: ${name}`);
    if (!entry.reason?.trim() || !entry.proof?.trim()) problems.push(`no reason or proof in e2e/once.json: ${name}`);
    if (!all.get(name)?.tags.has("once")) problems.push(`in e2e/once.json, but no test tagged @once: ${name}`);
  }
  for (const [name, { tags }] of all) {
    const once = tags.has("once");
    if (once && !names.includes(name)) problems.push(`tagged @once, but not in e2e/once.json: ${name}`);
    for (const tag of tags) if (tag !== "once") problems.push(`unknown tag @${tag}: ${name}`);
    const projects = running.get(name)?.projects ?? new Set<string>();
    const expected = once ? ONCE : ALL;
    if (projects.size !== expected.length || !expected.every((project) => projects.has(project))) {
      problems.push(`runs in ${[...projects].join(", ") || "no project"}, not ${expected.join(", ")}: ${name}`);
    }
  }
  for (const name of running.keys()) {
    if (!all.has(name)) problems.push(`runs, but is not listed with the config's filters removed: ${name}`);
  }
  return problems;
}
