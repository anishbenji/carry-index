import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { parse } from "yaml";
import { main } from "../src/cli.ts";
import { checkModuleGraph } from "../src/graph-check.ts";
import { graphReportPath } from "../src/graph-plugin.ts";
import { checkHeaders } from "../src/headers.ts";
import { pageAddress } from "../src/redirects.ts";
import type { ManifestEntry } from "../src/seal.ts";
import { seal } from "../src/seal.ts";
import { PUBLIC_SITE } from "../src/workers.ts";
import { fakeIo } from "./gate-io.ts";
import { listFiles, REPO_ROOT, tempDir, writeTree } from "./helpers.ts";

const WEB = join(REPO_ROOT, "apps", "web");
const VITE = join(WEB, "node_modules", ".bin", "vite");
const ADDRESSES = "data/published-addresses.json";

function addressProblems(listed: readonly string[], files: readonly string[]): string[] {
  const built = files.filter((file) => file !== "404.html").map(pageAddress);
  const lost = listed.filter((address) => !built.includes(address));
  const added = built.filter((address) => !listed.includes(address));
  return [
    ...lost.map((a) => `${a} is published but has no page now. Deleting its line in ${ADDRESSES} withdraws the page.`),
    ...added.map((a) => `${a} is a new page. Add this line to ${ADDRESSES}: ${JSON.stringify(a)}`),
  ];
}

function builtPages(root: string): string[] {
  return listFiles(root).filter((file) => file.endsWith(".html"));
}

function shortAddresses(root: string): string[] {
  const rules = readFileSync(join(root, "_redirects"), "utf8").trim().split("\n");
  return rules.flatMap((rule) => {
    const from = rule.split(" ")[0] ?? "";
    return from.endsWith("/") ? [] : [`${from.slice(1)}.html`];
  });
}

interface BagFile {
  model: { id: string };
  variants: { id: string; record?: string }[];
}

/**
 * Where a built site differs from the bag files. Each file has a page and a card on /bags, each listed version of a bag
 * with several has its place on the page, and a version kept only for comparison is in no page and no data file.
 */
function bagProblems(bags: readonly BagFile[], site: ReadonlyMap<string, string>): string[] {
  const shown = (files: string[], pattern: RegExp) =>
    files.flatMap((file) => [...(site.get(file) ?? "").matchAll(pattern)].map((match) => match[1] ?? ""));
  const names = [...site.keys()];
  const pages = names.flatMap((file) => /^bags\/([^/]+)\.html$/.exec(file)?.[1] ?? []);
  const cards = shown(
    names.filter((file) => file === "bags.html" || file.startsWith("bags/page/")),
    /\sdata-model="([^"]+)"/g,
  );
  const ids = bags.map((bag) => bag.model.id);
  const text = [...site.values()].join("\n");
  return [
    ...ids.filter((id) => !pages.includes(id)).map((id) => `${id}: no page`),
    ...ids.filter((id) => !cards.includes(id)).map((id) => `${id}: no card on /bags`),
    ...[...new Set([...pages, ...cards])].filter((id) => !ids.includes(id)).map((id) => `${id}: no bag file`),
    ...bags.flatMap(({ model, variants }) => {
      const listed = variants.filter((version) => version.record !== "comparison").map((version) => version.id);
      const versions = new Set(shown([`bags/${model.id}.html`], /\sdata-version="v-([^"]+)"/g));
      const missing = listed.length > 1 ? listed.filter((id) => !versions.has(id)) : [];
      const whole = (id: string) => new RegExp(`(?<![\\w-])(?:v-)?${id}(?![\\w-])`);
      const kept = variants.filter((version) => version.record === "comparison" && whole(version.id).test(text));
      return [
        ...missing.map((id) => `${id}: not on its bag's page`),
        ...[...versions].filter((id) => !listed.includes(id)).map((id) => `${id}: on its bag's page but not listed`),
        ...kept.map(({ id }) => `${id}: only for comparison, but on the site`),
      ];
    }),
  ];
}

function pageCoverage(manifest: readonly ManifestEntry[], report: unknown): string[] {
  const problems: string[] = [];
  const pages = manifest.filter((entry) => entry.path.endsWith(".html"));
  if (!pages.some((entry) => entry.path === "backpacks/uhmwpe.html")) problems.push("no listing page");
  if (!pages.some((entry) => entry.path.startsWith("bags/"))) problems.push("no bag page");
  const outputs = (report as { outputs?: { path: string; sha256: string }[] } | null)?.outputs ?? [];
  const listed = new Map(outputs.map((output) => [output.path, output.sha256]));
  for (const page of pages) {
    const sha256 = listed.get(page.path);
    if (sha256 === undefined) problems.push(`${page.path}: not in the report`);
    else if (sha256 !== page.sha256) problems.push(`${page.path}: report hash differs`);
  }
  return problems;
}

describe("the positive control's precondition (owner decision #22)", () => {
  const sha = (c: string) => c.repeat(64);
  const entry = (path: string, sha256: string): ManifestEntry => ({ path, size: 1, sha256 });
  const manifest = [
    entry("backpacks/uhmwpe.html", sha("a")),
    entry("bags/x.html", sha("b")),
    entry("404.html", sha("c")),
  ];
  const report = { outputs: manifest.map(({ path, sha256 }) => ({ path, sha256 })) };

  test("passes a site with the listing and a bag page, every page listed with its hash", () => {
    expect(pageCoverage(manifest, report)).toEqual([]);
  });

  test("fails a site with no bag page or no listing page", () => {
    expect(
      pageCoverage(
        manifest.filter((e) => !e.path.startsWith("bags/")),
        report,
      ),
    ).toEqual(["no bag page"]);
    expect(pageCoverage(manifest.slice(1), report)).toEqual(["no listing page"]);
    expect(pageCoverage([], { outputs: [] })).toEqual(["no listing page", "no bag page"]);
  });

  test("fails a sealed page the report does not list, or lists with another hash", () => {
    const unlisted = { outputs: report.outputs.filter((o) => o.path !== "bags/x.html") };
    expect(pageCoverage(manifest, unlisted)).toEqual(["bags/x.html: not in the report"]);
    const changed = { outputs: report.outputs.map((o) => (o.path === "404.html" ? { ...o, sha256: sha("d") } : o)) };
    expect(pageCoverage(manifest, changed)).toEqual(["404.html: report hash differs"]);
    expect(pageCoverage(manifest, null)).toHaveLength(3);
  });
});

describe("[slow] the apps/web build passes the gate", () => {
  // Build into a subfolder so sibling artefacts (.module-graph.json, .sheets) are removed by temp.cleanup().
  const temp = tempDir("cj-web-build-");
  const out = { root: join(temp.root, "client") };
  beforeAll(() => {
    execFileSync(VITE, ["build", "--outDir", out.root, "--emptyOutDir", "--logLevel", "error"], {
      cwd: WEB,
      encoding: "utf8",
    });
  }, 120_000);
  afterAll(() => temp.cleanup());

  test("[slow] the built output holds _headers, which passes every header rule, and the gate's check passes", {
    timeout: 120_000,
  }, async () => {
    expect(existsSync(join(out.root, "_headers"))).toBe(true);
    expect(checkHeaders(out.root, { requireFile: true })).toEqual([]);
    const fake = fakeIo();
    expect(await main(["check", out.root], fake.io)).toBe(0);
    expect(fake.spawned).toEqual([]);
    expect(fake.fetched).toEqual([]);
  });

  test("[slow] the real apps/web build writes a report the gate accepts for that build (positive control)", {
    timeout: 120_000,
  }, async () => {
    const sealed = await seal(out.root, PUBLIC_SITE);
    if (!sealed.ok) throw new Error(`seal failed: ${JSON.stringify(sealed.problems)}`);
    try {
      const report: unknown = JSON.parse(readFileSync(graphReportPath(out.root), "utf8"));
      expect(pageCoverage(sealed.bundle.manifest, report)).toEqual([]);
      expect(checkModuleGraph(out.root, sealed.bundle.manifest)).toEqual([]);
    } finally {
      rmSync(sealed.bundle.dir, { recursive: true, force: true });
    }
  });

  test("[slow] every published address has a built page or short address, and each of those is listed", () => {
    const published = JSON.parse(readFileSync(join(REPO_ROOT, ADDRESSES), "utf8")) as string[];
    expect(addressProblems(published, [...builtPages(out.root), ...shortAddresses(out.root)])).toEqual([]);
  });

  test("[slow] the site shows every bag file's listed versions, and no version kept only for comparison", () => {
    const folder = join(REPO_ROOT, "data/bags");
    const bags = listFiles(folder)
      .filter((file) => file.endsWith(".yaml"))
      .map((file) => parse(readFileSync(join(folder, file), "utf8")) as BagFile);
    expect(bags.length).toBeGreaterThan(0);
    const site = listFiles(out.root).filter((file) => /\.(?:html|json|js|xml)$/.test(file));
    expect(bagProblems(bags, new Map(site.map((file) => [file, readFileSync(join(out.root, file), "utf8")])))).toEqual(
      [],
    );
  });
});

describe("the site against the bag files", () => {
  const bags: BagFile[] = [
    { model: { id: "one-pack" }, variants: [{ id: "one-nylon" }, { id: "one-kept", record: "comparison" }] },
    { model: { id: "two-pack" }, variants: [{ id: "two-nylon" }, { id: "two-canvas", record: "full" }] },
  ];
  const radio = (id: string) => `<input type="radio" data-version="v-${id}">`;
  const site = {
    "bags.html": '<li data-model="one-pack"></li>',
    "bags/page/2.html": '<li data-model="two-pack"></li>',
    "bags/one-pack.html": "<h1>One</h1>",
    "bags/two-pack.html": radio("two-nylon") + radio("two-canvas"),
    "assets/later.json": '["one-nylon","two-nylon","two-canvas"]',
  };
  const problems = (change: Record<string, string>, without = "") =>
    bagProblems(bags, new Map(Object.entries({ ...site, ...change }).filter(([file]) => file !== without)));

  test("passes a site that shows what the files list", () => {
    expect(problems({})).toEqual([]);
  });

  test("fails when a bag has no page, no card or no file", () => {
    expect(problems({}, "bags/one-pack.html")).toEqual(["one-pack: no page"]);
    expect(problems({ "bags.html": "" })).toEqual(["one-pack: no card on /bags"]);
    expect(problems({ "bags/three-pack.html": "" })).toEqual(["three-pack: no bag file"]);
  });

  test("fails when a listed version is left out of its bag's page", () => {
    expect(problems({ "bags/two-pack.html": radio("two-nylon") })).toEqual(["two-canvas: not on its bag's page"]);
  });

  test("fails when a version kept only for comparison is on a page or in a data file", () => {
    expect(problems({ "bags/one-pack.html": radio("one-nylon") + radio("one-kept") })).toEqual([
      "one-kept: on its bag's page but not listed",
      "one-kept: only for comparison, but on the site",
    ]);
    expect(problems({ "assets/later.json": '["one-kept"]' })).toEqual([
      "one-kept: only for comparison, but on the site",
    ]);
    expect(problems({ "assets/later.json": '["one-kept-in-canvas"]' })).toEqual([]);
  });
});

test("a lost page and an unlisted page are each reported, and index.html is listed as /", () => {
  const listed = ["/", "/bags/example"];
  expect(addressProblems(listed, ["404.html", "index.html", "bags/example.html"])).toEqual([]);
  expect(addressProblems(listed, ["404.html", "index.html"])).toEqual([
    `/bags/example is published but has no page now. Deleting its line in ${ADDRESSES} withdraws the page.`,
  ]);
  expect(addressProblems(listed, ["404.html", "index.html", "bags/example.html", "bags/new.html"])).toEqual([
    `/bags/new is a new page. Add this line to ${ADDRESSES}: "/bags/new"`,
  ]);
});

test("a folder named like a listed page doesn't stand in for it", () => {
  const out = tempDir();
  try {
    writeTree(out.root, { "index.html": "", "bags/example.html/note.txt": "" });
    expect(addressProblems(["/", "/bags/example"], builtPages(out.root))).toEqual([
      `/bags/example is published but has no page now. Deleting its line in ${ADDRESSES} withdraws the page.`,
    ]);
  } finally {
    out.cleanup();
  }
});
