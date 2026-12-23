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
const ROOT_LINE = MINIMAL_HEADERS.split("\n").find((line) => line.includes("Content-Security-Policy:")) ?? "";
const BASE = MINIMAL_HEADERS.replace(ROOT_LINE, `  Content-Security-Policy: ${ROOT}`);
const replacing = (policy: string, pattern = "/bags/*") =>
  `${pattern}\n  ! Content-Security-Policy\n  Content-Security-Policy: ${policy}\n`;
const FILES = `default-src 'none'; ${LOCKED}; ${TYPES}`;
const SECTION = ROOT.replaceAll(HASH, OTHER);
const WEAK = [{ path: "_headers", rule: "headers-weak" }];

describe("a rule that replaces the site's policy for its own addresses", () => {
  test("passes with its own hashes, or with no source at all, and gives one policy", () => {
    const text = `${BASE}\n${replacing(FILES, "/*.svg")}\n${replacing(SECTION)}`;
    expect(headersIn(text)).toEqual([]);
    const policies = (path: string) => headerValues(text, `https://example.com${path}`, "content-security-policy");
    expect(policies("/about")).toEqual([ROOT]);
    expect(policies("/drawings/a/b.svg")).toEqual([FILES]);
    expect(policies("/bags/a")).toEqual([SECTION]);
    expect(policies("/bags")).toEqual([ROOT]);
  });

  test.each([
    ["removes the policy and sets none", `/bags/*\n  ! Content-Security-Policy\n`],
    ["removes the policy and sets another header", `/bags/*\n  ! Content-Security-Policy\n  X-Extra: a\n`],
    ["drops default-src", replacing(SECTION.replace("default-src 'none'; ", ""))],
    ["drops frame-ancestors", replacing(SECTION.replace("; frame-ancestors 'none'", ""))],
    ["drops base-uri", replacing(SECTION.replace("base-uri 'none'; ", ""))],
    ["drops Trusted Types", replacing(SECTION.replace(`; ${TYPES}`, ""))],
    ["loosens form-action", replacing(SECTION.replace("form-action 'none'", "form-action 'self'"))],
    [
      "allows a source the site's policy does not",
      replacing(SECTION.replace("default-src 'none'", "default-src 'self'")),
    ],
    ["allows images from another site", replacing(SECTION.replace("img-src 'self'", "img-src https://example.com"))],
    ["names a directive the site's policy does not", replacing(`${SECTION}; font-src 'self'`)],
    ["allows a hash outside scripts and styles", replacing(SECTION.replace("img-src 'self'", `img-src ${HASH}`))],
    ["allows inline styles", replacing(SECTION.replace(`style-src ${OTHER}`, "style-src 'unsafe-inline'"))],
    ["is on a host's address, which Cloudflare applies last", replacing(SECTION, "https://example.com/bags/*")],
  ])("is headers-weak when it %s", (_name, rule) => {
    expect(headersIn(`${BASE}\n${rule}`)).toEqual(WEAK);
  });

  test("is headers-weak before the rule it replaces: the site's policy would then join it", () => {
    expect(headersIn(`${replacing(SECTION)}\n${BASE}`)).toEqual(WEAK);
  });

  test("is headers-invalid with its policy set twice", () => {
    const twice = `${replacing(SECTION)}  Content-Security-Policy: ${SECTION}\n`;
    expect(headersIn(`${BASE}\n${twice}`)).toContainEqual({ path: "_headers", rule: "headers-invalid" });
  });

  test("may remove no other required header", () => {
    const rule = `/bags/*\n  ! X-Content-Type-Options\n  X-Extra: a\n`;
    expect(headersIn(`${BASE}\n${rule}`)).toEqual(WEAK);
  });
});
