import { afterAll, describe, expect, test } from "vitest";
import { checkHeaders, headerValues } from "../src/headers.ts";
import { MINIMAL_HEADERS, tempDir, writeTree } from "./helpers.ts";

const temps: { cleanup: () => void }[] = [];
afterAll(() => {
  for (const temp of temps) temp.cleanup();
});
const headersIn = (text: string) => {
  const dir = tempDir("cj-section-policy-");
  temps.push(dir);
  writeTree(dir.root, { _headers: text });
  return checkHeaders(dir.root);
};

const HASH = "'sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='";
const OTHER = "'sha256-BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB='";
const LOCKED = "base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const TYPES = "require-trusted-types-for 'script'; trusted-types 'none'";
const ROOT = `default-src 'none'; script-src 'self' ${HASH}; style-src ${HASH}; img-src 'self'; ${LOCKED}; ${TYPES}`;
const BAGS = ROOT.replaceAll(HASH, `${OTHER} ${HASH}`);
const FILES = `default-src 'none'; ${LOCKED}; ${TYPES}`;
const replacing = (policy: string, pattern = "/bags/*") =>
  `${pattern}\n  ! Content-Security-Policy\n  Content-Security-Policy: ${policy}\n`;
const FILE_RULES = ["css", "ico", "js", "json", "png", "svg", "txt", "woff2", "xml"].map((type) =>
  replacing(FILES, `/*.${type}`),
);
const ROOT_LINE = MINIMAL_HEADERS.split("\n").find((line) => line.includes("Content-Security-Policy:")) ?? "";
/** The site's rules and the nine for files, before the build adds the one for bag pages. */
const withRoot = (policy: string) =>
  [MINIMAL_HEADERS.replace(ROOT_LINE, `  Content-Security-Policy: ${policy}`), ...FILE_RULES].join("\n");
const BASE = withRoot(ROOT);
const site = (bags: string) => `${BASE}\n${replacing(bags)}`;
const WEAK = [{ path: "_headers", rule: "headers-weak" }];

describe("the rules that replace the site's policy", () => {
  test("pass before the build adds the bag rule", () => {
    expect(headersIn(BASE)).toEqual([]);
  });

  test("pass in the accepted forms, and give each address one policy", () => {
    const text = site(BAGS);
    expect(headersIn(text)).toEqual([]);
    const policies = (path: string) => headerValues(text, `https://example.com${path}`, "content-security-policy");
    expect(policies("/about")).toEqual([ROOT]);
    expect(policies("/drawings/a/b.svg")).toEqual([FILES]);
    expect(policies("/bags/a")).toEqual([BAGS]);
    expect(policies("/bags")).toEqual([ROOT]);
  });

  test.each([
    ["drops default-src", BAGS.replace("default-src 'none'; ", "")],
    ["drops frame-ancestors", BAGS.replace("; frame-ancestors 'none'", "")],
    ["drops base-uri", BAGS.replace("base-uri 'none'; ", "")],
    ["drops Trusted Types", BAGS.replace(`; ${TYPES}`, "")],
    ["loosens form-action", BAGS.replace("form-action 'none'", "form-action 'self'")],
    ["allows a source the site's does not", BAGS.replace("default-src 'none'", "default-src 'self'")],
    ["allows images from another site", BAGS.replace("img-src 'self'", "img-src https://example.com")],
    ["names a directive the site's does not", `${BAGS}; font-src 'self'`],
    ["allows a hash outside scripts and styles", BAGS.replace("img-src 'self'", `img-src 'self' ${HASH}`)],
    ["allows inline styles", BAGS.replace(`style-src ${OTHER}`, "style-src 'unsafe-inline'")],
    ["is only tighter than the site's", BAGS.replace("img-src 'self'", "img-src 'none'")],
  ])("are headers-weak when the bag pages' policy %s", (_name, bags) => {
    expect(headersIn(site(bags))).toEqual(WEAK);
  });

  test("are headers-weak when the bag pages' policy drops worker-src, which child-src would then stand in for", () => {
    const root = ROOT.replace("img-src", "worker-src 'none'; child-src 'self'; img-src");
    const bags = root.replace("worker-src 'none'; ", "");
    expect(headersIn(`${withRoot(root)}\n${replacing(root)}`)).toEqual([]);
    expect(headersIn(`${withRoot(root)}\n${replacing(bags)}`)).toEqual(WEAK);
  });

  test("are headers-weak when the bag rule would drop the policy another matching rule adds", () => {
    const stricter = `/bags*\n  Content-Security-Policy: default-src 'none'; ${LOCKED}\n`;
    expect(headersIn(`${BASE}\n${stricter}`)).toEqual(WEAK);
    expect(headersIn(`${BASE}\n${stricter}\n${replacing(BAGS)}`)).toEqual(WEAK);
  });

  const svg = replacing(FILES, "/*.svg");
  test.each([
    ["a file rule has another policy", site(BAGS).replace(svg, replacing(ROOT, "/*.svg"))],
    ["a file rule is missing", site(BAGS).replace(svg, "")],
    ["a file rule comes after the bag rule", `${site(BAGS).replace(svg, "")}\n${svg}`],
    ["the bag rule comes before the site's", `${replacing(BAGS)}\n${BASE}`],
    ["the bag rule only removes the policy", `${BASE}\n/bags/*\n  ! Content-Security-Policy\n`],
    ["the bag rule sets another header instead", `${BASE}\n/bags/*\n  ! Content-Security-Policy\n  X-Extra: a\n`],
    ["the bag rule does not remove the site's", `${BASE}\n/bags/*\n  Content-Security-Policy: ${BAGS}\n`],
    ["the bag rule is on a host's address", `${BASE}\n${replacing(BAGS, "https://example.com/bags/*")}`],
    ["another address has a rule too", `${site(BAGS)}\n${replacing(BAGS, "/fabrics/*")}`],
    ["the site's own rule removes the policy", site(BAGS).replace("/*\n", "/*\n  ! Content-Security-Policy\n")],
  ])("are headers-weak when %s", (_name, text) => {
    expect(text).not.toBe(site(BAGS));
    expect(headersIn(text)).toEqual(WEAK);
  });

  test("are headers-invalid with the bag pages' policy set twice", () => {
    const twice = `${site(BAGS)}  Content-Security-Policy: ${BAGS}\n`;
    expect(headersIn(twice)).toContainEqual({ path: "_headers", rule: "headers-invalid" });
  });

  test("may remove no other required header", () => {
    expect(headersIn(`${site(BAGS)}\n/about\n  ! X-Content-Type-Options\n  X-Extra: a\n`)).toEqual(WEAK);
  });
});

test("a line's length counts its spaces, as Cloudflare's limit does", () => {
  const line = `  X-Extra: ${"a".repeat(1989)}`;
  expect(line).toHaveLength(2000);
  const over = [{ path: "_headers", rule: "headers-over-limit" }];
  const rule = `${site(BAGS)}\n/about\n  X-Other: a\n`;
  expect(headersIn(`${rule}${line}\n`)).toEqual([]);
  expect(headersIn(`${rule} ${line}\n`)).toEqual(over);
  expect(headersIn(`${rule}${line} \n`)).toEqual(over);
});
