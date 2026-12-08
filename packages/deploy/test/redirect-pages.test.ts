/**
 * Every gate command checks each sealed redirect against the sealed pages (R2): a rule may not hide something the site
 * serves, and it must lead to a built page. The seal's own `_redirects` rules are tested in `sol-r2-redirects.test.ts`
 * and `sol-r3-redirects.test.ts`.
 */
import { afterEach, describe, expect, test } from "vitest";
import { main } from "../src/cli.ts";
import { NOT_FOUND_PROBE, redirectProblems } from "../src/redirects.ts";
import { ENV } from "./fake-cloudflare.ts";
import { fakeIo } from "./gate-io.ts";
import type { TempDir } from "./helpers.ts";
import { MINIMAL_PAGE, minimalSite } from "./helpers.ts";

const FILES = ["404.html", "_headers", "_redirects", "about.html", "bags/404.html", "bags/example.html", "favicon.svg"];
const REFUSED = { path: "_redirects", rule: "redirects-invalid" };
const spellings = (page: string) => [page, `${page}/`, `${page}.html`, `${page}/index`, `${page}/index.html`];

describe("redirectProblems", () => {
  test.each<[string, string[]]>([
    ["a status other than 301 or 302", ["200", "303", "307", "308"].map((status) => `/old /about ${status}`)],
    ["no status", ["/old /about", "/old /about # 301"]],
    [
      "a splat or placeholder",
      ["/old/* /about 301", "/old/:id /about 301", "/old /bags/:id 301", "/old /about?x=* 301"],
    ],
    ["a source with a query or fragment", ["/old?x=1 /about 301", "/old#x /about 301"]],
    ["a source not in its normal form", ["/a/../old /about 301", "/%61bout /about 301", "/bags//example /about 301"]],
    ["a served file as the source", ["/favicon.svg /about 301"]],
    ["a page's spelling as the source", spellings("/bags/example").map((from) => `${from} /about 301`)],
    ["the 404 page's spelling as the source", spellings("/404").map((from) => `${from} /about 301`)],
    ["the 404 probe as the source", [`${NOT_FOUND_PROBE} /about 301`]],
    ["a target on another site", ["/old https://example.com/about 301", "/old //example.com/about 301"]],
    [
      "a target that is not a page's address",
      ["/missing", "/about/", "/about.html", "/favicon.svg", "/"].map((to) => `/old ${to} 301`),
    ],
    ["the 404 page as the target", ["/old /404 301", "/old /404.html 301", "/old /bags/404 301"]],
  ])("refuses %s", (_, rules) => {
    for (const rule of rules) expect(redirectProblems(`${rule}\n`, FILES), rule).toEqual([REFUSED]);
  });

  test("refuses the same source twice", () => {
    expect(redirectProblems("/old /about 301\n/old /bags/example 301\n", FILES)).toEqual([REFUSED]);
  });

  test("with a root index.html, refuses its spellings as sources and accepts only / as its address", () => {
    const files = [...FILES, "index.html"];
    for (const from of ["/", ...spellings("/index")]) {
      expect(redirectProblems(`${from} /about 302\n`, files), from).toEqual([REFUSED]);
    }
    expect(redirectProblems("/old / 301\n", files)).toEqual([]);
    expect(redirectProblems("/old /index 301\n", files)).toEqual([REFUSED]);
  });

  test("with a folder's index.html, refuses its spellings as sources and accepts only the folder's address", () => {
    const files = [...FILES, "bags/index.html"];
    for (const from of [...spellings("/bags"), ...spellings("/bags/index")]) {
      expect(redirectProblems(`${from} /about 302\n`, files), from).toEqual([REFUSED]);
    }
    expect(redirectProblems("/old /bags 301\n", files)).toEqual([]);
    expect(redirectProblems("/old /bags/index 301\n", files)).toEqual([REFUSED]);
  });

  test.each([
    ["today's rule", "/ /uhmwpe-backpacks 302\n"],
    ["a target with a query and fragment", "/old /about?x=1#y 301\n"],
    ["comments, blank lines and CRLF", "# moved\r\n\r\n/old\t/about  301 # why\r\n"],
    ["an empty file", ""],
  ])("accepts %s", (_, text) => {
    expect(redirectProblems(text, [...FILES, "uhmwpe-backpacks.html"])).toEqual([]);
  });
});

describe("the gate", () => {
  const temps: TempDir[] = [];
  afterEach(() => {
    for (const t of temps.splice(0)) t.cleanup();
  });
  const site = (files: Record<string, string>): string => {
    const dir = minimalSite({ "about.html": MINIMAL_PAGE, ...files });
    temps.push(dir);
    return dir.root;
  };

  test.each(["check", "compare", "deploy", "triggers"])("%s refuses a redirect that hides a page", async (command) => {
    const fake = fakeIo({ env: ENV });
    expect(await main([command, site({ _redirects: "/about /about 301\n" })], fake.io)).toBe(1);
    expect(fake.lines).toEqual([
      'redirects-invalid: "_redirects"',
      "gate: bundle scan failed with 1 problem(s); nothing was uploaded",
    ]);
    expect([fake.spawned, fake.fetched]).toEqual([[], []]);
  });

  test.each<[string, Record<string, string>]>([
    ["a redirect to a page", { _redirects: "/ /about 302\n" }],
    ["an empty _redirects", { _redirects: "" }],
    ["no _redirects", {}],
  ])("check passes with %s", async (_, files) => {
    expect(await main(["check", site(files)], fakeIo().io)).toBe(0);
  });
});
