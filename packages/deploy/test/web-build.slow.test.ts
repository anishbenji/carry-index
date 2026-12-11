/**
 * [slow] The real apps/web build passes the gate: it runs the app's own pinned Vite into a temp folder (never the
 * checkout's dist/), then requires `_headers` in the output, `checkHeaders` clean, and the gate's `check` exit 0. Its
 * pages must also be exactly those in `data/published-addresses.json` (R2), so none disappears unnoticed.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { main } from "../src/cli.ts";
import { checkHeaders } from "../src/headers.ts";
import { pageAddress } from "../src/redirects.ts";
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
