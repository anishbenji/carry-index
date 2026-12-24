import { describe, expect, it } from "vitest";
import { evaluatePolicyLines } from "../src/policy-lines.ts";

const NAME = "  Content-Security-Policy: ";
const HASHES = "script-src 'self' 'sha256-A='; style-src 'sha256-B=' 'sha256-C='";
const policy = (length: number, value = HASHES) => NAME + value.padEnd(length - NAME.length, "x");
const headers = (site: string, bags: string) => `/*\n${site}\n/bags/*\n  ! Content-Security-Policy\n${bags}\n`;

describe("evaluatePolicyLines", () => {
  it("passes lines under 1,800 characters, giving each rule's length and hash counts", () => {
    expect(evaluatePolicyLines(headers(policy(1799), policy(700)))).toEqual({
      ok: true,
      lines: [
        "CSP line of /*: 1799 characters, 2 style hashes, 1 script hashes",
        "CSP line of /bags/*: 700 characters, 2 style hashes, 1 script hashes",
      ],
    });
  });

  it.each([
    ["the site's", headers(policy(1800), policy(700)), "/*"],
    ["the bag pages'", headers(policy(700), policy(1800)), "/bags/*"],
    ["one that ends in a space", headers(`${policy(1799)} `, policy(700)), "/*"],
    ["one in lower case", headers(policy(1800).toLowerCase(), policy(700)), "/*"],
    ["one without a hash", headers(policy(700), policy(1800, "default-src 'none'")), "/bags/*"],
  ])("fails when %s line reaches 1,800, naming its rule", (_what, text, rule) => {
    const { ok, lines } = evaluatePolicyLines(text);
    expect(ok).toBe(false);
    expect(lines.filter((line) => line.startsWith("CSP line too long"))).toEqual([
      `CSP line too long: ${rule} has 1800 characters; keep it under 1800, as the deploy gate refuses more than 2000 (docs/public-site.md, "Where each policy applies")`,
    ]);
  });

  it("fails when the build has no policy", () => {
    expect(evaluatePolicyLines("/*\n  X-Content-Type-Options: nosniff\n").ok).toBe(false);
  });
});
