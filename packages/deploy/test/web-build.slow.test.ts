/**
 * [slow] The real apps/web build passes the gate: it runs the app's own pinned Vite into a temp folder (never the
 * checkout's dist/), then requires `_headers` in the output, `checkHeaders` clean, and the gate's `check` exit 0. Its
 * pages must also be exactly those in `data/published-addresses.json` (R2), so none disappears unnoticed.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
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

/** What differs between the listed addresses and those of the built `files`; 404.html has no address of its own. */
function addressProblems(listed: readonly string[], files: readonly string[]): string[] {
  const built = files.filter((file) => file !== "404.html").map(pageAddress);
  const lost = listed.filter((address) => !built.includes(address));
  const added = built.filter((address) => !listed.includes(address));
  return [
    ...lost.map((a) => `${a} is published but has no page now. Deleting its line in ${ADDRESSES} withdraws the page.`),
    ...added.map((a) => `${a} is a new page. Add this line to ${ADDRESSES}: ${JSON.stringify(a)}`),
  ];
}

/** The built pages under `root`: files only, so a folder named like a page doesn't count as one. */
function builtPages(root: string): string[] {
  return listFiles(root).filter((file) => file.endsWith(".html"));
}

/** The short addresses the build's `_redirects` answers (ADR-0056), as page files; `/` and slash spellings are no promise. */
function shortAddresses(root: string): string[] {
  const rules = readFileSync(join(root, "_redirects"), "utf8").trim().split("\n");
  return rules.flatMap((rule) => {
    const from = rule.split(" ")[0] ?? "";
    return from.endsWith("/") ? [] : [`${from.slice(1)}.html`];
  });
}

/**
 * The positive control's precondition (owner decision #22, 2026-11-28, option (a)): the sealed site is not vacuous
 * (it holds the listing page and at least one bag page), and the build-graph report lists every sealed page with the
 * sealed file's SHA-256. Returns what is wrong, empty when nothing is.
 */
function pageCoverage(manifest: readonly ManifestEntry[], report: unknown): string[] {
  const problems: string[] = [];
  const pages = manifest.filter((entry) => entry.path.endsWith(".html"));
  if (!pages.some((entry) => entry.path === "uhmwpe-backpacks.html")) problems.push("no listing page");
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
    entry("uhmwpe-backpacks.html", sha("a")),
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
  // The build also writes beside its output folder, so that folder is inside the one deleted at the end.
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
