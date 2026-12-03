/**
 * `headerValues`: the values a `_headers` file has the Workers asset server send for one header on one URL, as the
 * asset worker's rules engine matches rules (wrangler-dist/cli.js:221946) and `attachHeaders` applies them
 * (cli.js:372124). The Lighthouse gate compares a measured page's `X-Robots-Tag` with it.
 */
import { describe, expect, test } from "vitest";
import { headerValues } from "../src/headers.ts";

const SITE = [
  "/*",
  "  X-Content-Type-Options: nosniff",
  "https://:version.:subdomain.workers.dev/*",
  "  X-Robots-Tag: noindex",
  "https://:subdomain.workers.dev/*",
  "  X-Robots-Tag: noindex",
  "/assets/*",
  "  Cache-Control: public, max-age=31536000, immutable",
  "",
].join("\n");

describe("headerValues", () => {
  test("sends no X-Robots-Tag on the site's own host or locally, and noindex on a workers.dev host", () => {
    for (const url of [
      "https://example.com/fabrics/ultra",
      "http://127.0.0.1:8828/",
      "https://example.com/assets/a.js",
    ]) {
      expect(headerValues(SITE, url, "X-Robots-Tag")).toEqual([]);
    }
    // A host placeholder is one label, so each host rule matches its own depth of workers.dev host and no other.
    expect(headerValues(SITE, "https://site.example.workers.dev/fabrics", "x-robots-tag")).toEqual(["noindex"]);
    expect(headerValues(SITE, "https://example.workers.dev/", "x-robots-tag")).toEqual(["noindex"]);
    expect(headerValues(SITE, "https://v1.site.example.workers.dev/", "x-robots-tag")).toEqual([]);
  });

  test("matches a path rule's splat and placeholders, fills them into the value, and joins repeats in one rule", () => {
    const text =
      "/bags/:slug\n  X-Robots-Tag: noindex\n  X-Robots-Tag: max-snippet::slug\n/drawings/*\n  Link: </:splat>\n";
    expect(headerValues(text, "https://example.com/bags/tp4", "x-robots-tag")).toEqual(["noindex, max-snippet:tp4"]);
    expect(headerValues(text, "https://example.com/bags/tp4/x", "x-robots-tag")).toEqual([]);
    expect(headerValues(text, "https://example.com/drawings/a/b.svg", "link")).toEqual(["</a/b.svg>"]);
  });

  test("applies matching rules in file order, a ! line dropping what an earlier rule set", () => {
    const text = "/*\n  X-Robots-Tag: noarchive\n/bags/*\n  ! X-Robots-Tag\n/bags/tp4\n  X-Robots-Tag: nosnippet\n";
    expect(headerValues(text, "https://example.com/about", "x-robots-tag")).toEqual(["noarchive"]);
    expect(headerValues(text, "https://example.com/bags/x", "x-robots-tag")).toEqual([]);
    expect(headerValues(text, "https://example.com/bags/tp4", "x-robots-tag")).toEqual(["nosnippet"]);
    expect(
      headerValues("/*\n  X-Robots-Tag: a\n/b\n  X-Robots-Tag: b\n", "https://example.com/b", "X-Robots-Tag"),
    ).toEqual(["a", "b"]);
  });
});
