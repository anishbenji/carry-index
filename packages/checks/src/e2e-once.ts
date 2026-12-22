/** A test as `playwright test --list --reporter=json` gives it: one entry per project it runs in. */
interface ListedSpec {
  title: string;
  file: string;
  tags: string[];
  tests: Array<{ projectName: string; annotations?: Array<{ type: string; description?: string }> }>;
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

/** An entry of `e2e/once.json`. */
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
 * What is wrong with the setup tags (`@once`, `@light`, `@desktop`, `@phone-light`). `every` lists the suite with the
 * config's filters removed, `run` as the config runs it, and `approved` is `e2e/once.json`. A tagged test must be
 * approved for that exact tag and run only in its projects; every untagged test must run in all four projects.
 */
export function onceProblems(every: Listing, run: Listing, approved: readonly OnceEntry[]): string[] {
  const problems: string[] = [];
  const all = testsOf(every);
  const running = testsOf(run);
  if (all.size === 0) problems.push("no tests were listed");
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
    const found = all.get(name);
    const setupTags = [...(found?.tags ?? [])].filter(isSetupTag);
    if (!found || setupTags.length === 0) {
      problems.push(`in e2e/once.json as @${entry.tag}, but no test has that tag: ${name}`);
    } else if (setupTags.length === 1 && setupTags[0] !== entry.tag) {
      problems.push(`in e2e/once.json as @${entry.tag}, but test is tagged @${setupTags[0]}: ${name}`);
    }
  }
  for (const [name, { tags }] of all) {
    const unknown = [...tags].filter((tag) => !isSetupTag(tag));
    for (const tag of unknown) problems.push(`unknown tag @${tag}: ${name}`);
    const setupTags = [...tags].filter(isSetupTag);
    if (setupTags.length > 1) {
      problems.push(`more than one setup tag (${setupTags.map((t) => `@${t}`).join(", ")}): ${name}`);
      continue;
    }
    const tag = setupTags[0];
    if (tag && !approvedByName.has(name)) problems.push(`tagged @${tag}, but not in e2e/once.json: ${name}`);
    const projects = running.get(name)?.projects ?? new Set<string>();
    const expected = tag ? PROJECTS_BY_TAG[tag] : ALL;
    if (projects.size !== expected.length || !expected.every((project) => projects.has(project))) {
      problems.push(`runs in ${[...projects].join(", ") || "no project"}, not ${expected.join(", ")}: ${name}`);
    }
  }
  for (const name of running.keys()) {
    if (!all.has(name)) problems.push(`runs, but is not listed with the config's filters removed: ${name}`);
  }
  return problems;
}

/** The bags each part of a split test names (`e2e/bag-parts.ts`), by file, project and the title the parts share. */
export function partedBags(listing: Listing): Map<string, string[]> {
  const found = new Map<string, string[]>();
  const visit = (suite: ListedSuite) => {
    for (const spec of suite.specs ?? []) {
      for (const { projectName, annotations = [] } of spec.tests) {
        const bags = annotations.find(({ type }) => type === "bags")?.description?.split(" ");
        if (!bags) continue;
        const test = `${spec.file} › ${spec.title.replace(/ \(part \d+ of \d+\)$/, "")} [${projectName}]`;
        found.set(test, [...(found.get(test) ?? []), ...bags]);
      }
    }
    suite.suites?.forEach(visit);
  };
  listing.suites.forEach(visit);
  return found;
}
