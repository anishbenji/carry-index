import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import {
  BROTLI_EDGE_MARGIN_BYTES,
  COMBINED_SCRIPTS_LIMIT_BYTES,
  evaluateAssetCoverage,
  evaluateCombinedScripts,
  evaluateEachFileSizes,
  evaluateEdgeSizes,
} from "../src/edge.ts";
import { makeTree } from "./helpers.ts";

let cleanups: Array<() => void> = [];
afterEach(() => {
  for (const c of cleanups) c();
  cleanups = [];
});

const code = Array.from({ length: 400 }, (_, i) => `export const v${i} = ${i * 7919} % ${i + 3};`).join("\n");
const gzip8 = gzipSync(code, { level: 8 }).length;
const brotli4 = brotliCompressSync(code, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } }).length;

function root(limit: string): string {
  const targets = [{ path: "apps/web/dist/client/assets/*.js", limit }];
  const t = makeTree({
    "package.json": JSON.stringify({ "size-limit": targets }),
    "apps/web/dist/client/assets/main.js": code,
  });
  cleanups.push(t.cleanup);
  return t.root;
}

describe("evaluateEdgeSizes", () => {
  it("reports gzip level 8 and Brotli quality 4 for each target and passes under the limit", () => {
    const result = evaluateEdgeSizes(root("1 MB"));
    expect(result.ok).toBe(true);
    expect(result.lines.join("\n")).toContain(`gzip 8: ${gzip8} B`);
    expect(result.lines.join("\n")).toContain(`brotli 4: ${brotli4} B`);
  });

  it("gates on the larger of the two edge sizes", () => {
    const larger = Math.max(gzip8, brotli4);
    expect(evaluateEdgeSizes(root(`${larger} B`)).ok).toBe(true);
    expect(evaluateEdgeSizes(root(`${larger - 1} B`)).ok).toBe(false);
  });

  it("fails when a target matches no files", () => {
    const t = makeTree({ "package.json": JSON.stringify({ "size-limit": [{ path: "nothing/*.js", limit: "1 MB" }] }) });
    cleanups.push(t.cleanup);
    expect(evaluateEdgeSizes(t.root).ok).toBe(false);
  });
});

describe("evaluateEdgeSizes on a row measured uncompressed", () => {
  let seed = 1;
  const incompressible = Uint8Array.from({ length: 4000 }, () => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    return seed >> 23;
  });

  function rawRoot(limit: string): string {
    const targets = [{ path: "apps/web/dist/client/assets/*.woff2", gzip: false, brotli: false, limit }];
    const t = makeTree({
      "package.json": JSON.stringify({ "size-limit": targets }),
      "apps/web/dist/client/assets/font-AbCd_9-z.woff2": incompressible,
    });
    cleanups.push(t.cleanup);
    return t.root;
  }

  it("passes a file at its limit, though gzip and Brotli would make it larger", () => {
    expect(gzipSync(incompressible, { level: 8 }).length).toBeGreaterThan(incompressible.length);
    const result = evaluateEdgeSizes(rawRoot(`${incompressible.length} B`));
    expect(result.ok).toBe(true);
    expect(result.lines).toEqual([
      `edge size: apps/web/dist/client/assets/*.woff2: uncompressed: ${incompressible.length} B, limit ${incompressible.length} B: pass`,
    ]);
  });

  it("fails a file one byte over its limit", () => {
    const result = evaluateEdgeSizes(rawRoot(`${incompressible.length - 1} B`));
    expect(result.ok).toBe(false);
    expect(result.lines.join("\n")).toContain(`uncompressed: ${incompressible.length} B`);
  });
});

describe("evaluateEachFileSizes", () => {
  const small = "<svg>small</svg>";
  const largest = (text: string) =>
    Math.max(
      gzipSync(text, { level: 9 }).length,
      gzipSync(text, { level: 8 }).length,
      brotliCompressSync(text, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length,
      brotliCompressSync(text, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } }).length,
    );

  function tree(rows: unknown): string {
    const t = makeTree({
      "package.json": JSON.stringify({ "size-limit": [], "size-limit-each-file": rows }),
      "apps/web/dist/client/drawings/a/a.svg": small,
      "apps/web/dist/client/drawings/b/b.svg": code,
    });
    cleanups.push(t.cleanup);
    return t.root;
  }
  const row = (limit: string) => [{ name: "each drawing", path: "apps/web/dist/client/drawings/**/*.svg", limit }];

  it("holds every matching file to the limit at the largest of gzip 8 and 9 and Brotli 4 and 11", () => {
    expect(evaluateEachFileSizes(tree(row(`${largest(code)} B`))).ok).toBe(true);
    const over = evaluateEachFileSizes(tree(row(`${largest(code) - 1} B`)));
    expect(over.ok).toBe(false);
    expect(over.lines.join("\n")).toMatch(/drawings\/b\/b\.svg.*FAIL/);
    expect(over.lines.join("\n")).not.toMatch(/drawings\/a\/a\.svg.*FAIL/);
  });

  it("fails a row that matches no file or has no readable limit", () => {
    expect(evaluateEachFileSizes(tree([{ path: "nothing/*.svg", limit: "1 MB" }])).ok).toBe(false);
    expect(evaluateEachFileSizes(tree([{ path: "apps/web/dist/client/drawings/**/*.svg", limit: "big" }])).ok).toBe(
      false,
    );
    expect(evaluateEachFileSizes(tree("not a list")).ok).toBe(false);
  });

  it("passes with a note when there are no per-file rows", () => {
    const t = makeTree({ "package.json": JSON.stringify({ "size-limit": [] }) });
    cleanups.push(t.cleanup);
    expect(evaluateEachFileSizes(t.root)).toEqual({ ok: true, lines: ["each-file size: no rows"] });
  });
});

describe("Brotli edge safety margin", () => {
  let seed = 7;
  const brotliHeavier = Array.from({ length: 3000 }, () => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    return "abcdefghijklmnop"[seed % 16];
  }).join("");
  const rawGzip = Math.max(gzipSync(brotliHeavier, { level: 8 }).length, gzipSync(brotliHeavier, { level: 9 }).length);
  const rawBrotli4 = brotliCompressSync(brotliHeavier, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } }).length;
  const rawBrotli = Math.max(
    rawBrotli4,
    brotliCompressSync(brotliHeavier, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length,
  );

  it("holds evaluateEdgeSizes to Brotli plus the per-file edge margin and fails a missing glob in a multi-glob row", () => {
    expect(BROTLI_EDGE_MARGIN_BYTES).toBeGreaterThanOrEqual(92);
    expect(rawBrotli4).toBeGreaterThan(rawGzip);

    const single = (limit: number) => {
      const t = makeTree({
        "package.json": JSON.stringify({
          "size-limit": [{ path: "apps/web/dist/client.sheets/large-list.css", brotli: true, limit: `${limit} B` }],
        }),
        "apps/web/dist/client.sheets/large-list.css": brotliHeavier,
      });
      cleanups.push(t.cleanup);
      return t.root;
    };

    const withMargin = rawBrotli4 + BROTLI_EDGE_MARGIN_BYTES;
    expect(evaluateEdgeSizes(single(withMargin)).ok).toBe(true);
    const over = evaluateEdgeSizes(single(withMargin - 1));
    expect(over.ok).toBe(false);
    expect(over.lines.join("\n")).toContain(`+${BROTLI_EDGE_MARGIN_BYTES} B margin`);

    const pair = (limit: number) => {
      const t = makeTree({
        "package.json": JSON.stringify({
          "size-limit": [
            {
              path: ["apps/web/dist/client/assets/a.js", "apps/web/dist/client/assets/b.js"],
              brotli: true,
              limit: `${limit} B`,
            },
          ],
        }),
        "apps/web/dist/client/assets/a.js": brotliHeavier,
        "apps/web/dist/client/assets/b.js": brotliHeavier,
      });
      cleanups.push(t.cleanup);
      return t.root;
    };

    expect(evaluateEdgeSizes(pair(2 * withMargin)).ok).toBe(true);
    expect(evaluateEdgeSizes(pair(2 * withMargin - 1)).ok).toBe(false);

    const missingSecond = makeTree({
      "package.json": JSON.stringify({
        "size-limit": [
          {
            path: ["apps/web/dist/client/assets/a.js", "apps/web/dist/client/assets/missing-*.js"],
            brotli: true,
            limit: "1 MB",
          },
        ],
      }),
      "apps/web/dist/client/assets/a.js": brotliHeavier,
    });
    cleanups.push(missingSecond.cleanup);
    const missing = evaluateEdgeSizes(missingSecond.root);
    expect(missing.ok).toBe(false);
    expect(missing.lines.join("\n")).toContain("apps/web/dist/client/assets/missing-*.js matches no file");
  });

  it("holds evaluateEachFileSizes to Brotli plus the edge margin", () => {
    expect(rawBrotli).toBeGreaterThan(rawGzip);
    const tree = (limit: number) => {
      const t = makeTree({
        "package.json": JSON.stringify({
          "size-limit": [],
          "size-limit-each-file": [
            { name: "each", path: "apps/web/dist/client/drawings/**/*.svg", limit: `${limit} B` },
          ],
        }),
        "apps/web/dist/client/drawings/a/a.svg": brotliHeavier,
      });
      cleanups.push(t.cleanup);
      return t.root;
    };
    const withMargin = rawBrotli + BROTLI_EDGE_MARGIN_BYTES;
    expect(evaluateEachFileSizes(tree(withMargin)).ok).toBe(true);
    expect(evaluateEachFileSizes(tree(withMargin - 1)).ok).toBe(false);
  });
});

describe("evaluateCombinedScripts", () => {
  const assets = "apps/web/dist/client/assets";
  const check = (files: Record<string, string | Uint8Array>) => {
    const t = makeTree(files);
    cleanups.push(t.cleanup);
    return evaluateCombinedScripts(t.root);
  };
  // Random bytes do not compress, so each file's length is close to its compressed size.
  const bytes = (length: number) => randomBytes(length);

  it("holds the filters and a combined list's script to 14,000 B together, though each is under it alone", () => {
    expect(COMBINED_SCRIPTS_LIMIT_BYTES).toBe(14_000);
    const pair = (each: number) =>
      check({
        [`${assets}/listing-controls-12345678.js`]: bytes(each),
        [`${assets}/large-combined-12345678.js`]: bytes(each),
      });
    expect(pair(6_800).ok).toBe(true);
    const over = pair(7_000);
    expect(over.ok).toBe(false);
    expect(over.lines.join()).toMatch(/limit 14000 B: FAIL/);
  });

  it("passes a site with no numbered combined list and fails one whose filters script is missing", () => {
    expect(check({ [`${assets}/listing-controls-12345678.js`]: bytes(20_000) }).ok).toBe(true);
    expect(check({ [`${assets}/large-combined-12345678.js`]: "go();" })).toEqual({
      ok: false,
      lines: ["combined list scripts: listing-controls matches no file; failing"],
    });
  });
});

describe("evaluateAssetCoverage", () => {
  it("counts a combined list's script as covered by its own check", () => {
    const t = makeTree({
      "package.json": JSON.stringify({ "size-limit": [] }),
      "apps/web/dist/client/assets/large-combined-12345678.js": "go();",
    });
    cleanups.push(t.cleanup);
    expect(evaluateAssetCoverage(t.root).lines.join("\n")).not.toContain("large-combined");
  });

  it.each([[[]], [["pouches"]], [["pouches", "totes", "duffels", "messengers"]]])(
    "covers the listing sheets of slings and %j",
    (lists) => {
      const t = makeTree({
        "package.json": readFileSync(new URL("../../../package.json", import.meta.url), "utf8"),
        "apps/web/dist/client/assets/weight-chart-12345678.js": "export {};",
        "apps/web/dist/client.sheets/slings.css": "body{}",
        ...Object.fromEntries(lists.map((list) => [`apps/web/dist/client.sheets/${list}.css`, "h1{}"])),
        "apps/web/dist/client/drawings/bag/sketch/bag-front.svg": "<svg/>",
        "apps/web/dist/client/drawings/bag/sketch/bag-back.svg": "<svg/>",
      });
      cleanups.push(t.cleanup);
      const coverage = evaluateAssetCoverage(t.root);
      expect(coverage.ok, coverage.lines.join("\n")).toBe(true);
      const sizes = evaluateEachFileSizes(t.root);
      expect(sizes.ok, sizes.lines.join("\n")).toBe(true);
    },
  );

  it("passes when every built stylesheet and script is covered in both gzip and Brotli", () => {
    const t = makeTree({
      "package.json": JSON.stringify({
        "size-limit": [
          { path: "apps/web/dist/client.sheets/large-list.css", gzip: true, limit: "10 kB" },
          { path: "apps/web/dist/client.sheets/large-list.css", brotli: true, limit: "10 kB" },
          {
            path: ["apps/web/dist/client/assets/listing-controls-*.js", "apps/web/dist/client/assets/large-list-*.js"],
            gzip: true,
            limit: "14 kB",
          },
          {
            path: ["apps/web/dist/client/assets/listing-controls-*.js", "apps/web/dist/client/assets/large-list-*.js"],
            brotli: true,
            limit: "14 kB",
          },
        ],
        "size-limit-each-file": [{ path: "apps/web/dist/client.sheets/slings.css", limit: "10 kB" }],
      }),
      "apps/web/dist/client.sheets/large-list.css": "body{}",
      "apps/web/dist/client.sheets/slings.css": "body{}",
      "apps/web/dist/client/assets/listing-controls-12345678.js": "export const a=1;",
      "apps/web/dist/client/assets/large-list-12345678.js": "export const b=2;",
    });
    cleanups.push(t.cleanup);
    const result = evaluateAssetCoverage(t.root);
    expect(result.ok).toBe(true);
    expect(result.lines.join("\n")).toContain("4 built stylesheet(s) and script(s) covered");
  });

  it("fails naming any built stylesheet or script left out of gzip or Brotli checks", () => {
    const t = makeTree({
      "package.json": JSON.stringify({
        "size-limit": [
          { path: "apps/web/dist/client.sheets/listing.css", gzip: true, limit: "10 kB" },
          { path: "apps/web/dist/client.sheets/listing.css", brotli: true, limit: "10 kB" },
          { path: "apps/web/dist/client.sheets/slings.css", gzip: true, limit: "10 kB" },
        ],
      }),
      "apps/web/dist/client.sheets/listing.css": "body{}",
      "apps/web/dist/client.sheets/large-list.css": "body{}",
      "apps/web/dist/client.sheets/slings.css": "body{}",
      "apps/web/dist/client/assets/large-list-12345678.js": "export const b=2;",
    });
    cleanups.push(t.cleanup);
    const result = evaluateAssetCoverage(t.root);
    expect(result.ok).toBe(false);
    const out = result.lines.join("\n");
    expect(out).toContain(
      "apps/web/dist/client.sheets/large-list.css: not covered by size-limit (gzip and Brotli): FAIL",
    );
    expect(out).toContain("apps/web/dist/client.sheets/slings.css: not covered by size-limit (Brotli): FAIL");
    expect(out).toContain(
      "apps/web/dist/client/assets/large-list-12345678.js: not covered by size-limit (gzip and Brotli): FAIL",
    );
    expect(out).not.toContain("apps/web/dist/client.sheets/listing.css");
  });

  it("fails on a stylesheet emitted into apps/web/dist/client/assets/", () => {
    const t = makeTree({
      "package.json": JSON.stringify({
        "size-limit": [
          { path: "apps/web/dist/client.sheets/shared.css", gzip: true, limit: "10 kB" },
          { path: "apps/web/dist/client.sheets/shared.css", brotli: true, limit: "10 kB" },
        ],
      }),
      "apps/web/dist/client.sheets/shared.css": "body{}",
      "apps/web/dist/client/assets/extra-12345678.css": "body{}",
    });
    cleanups.push(t.cleanup);
    const result = evaluateAssetCoverage(t.root);
    expect(result.ok).toBe(false);
    expect(result.lines.join("\n")).toContain(
      "apps/web/dist/client/assets/extra-12345678.css: not covered by size-limit (gzip and Brotli): FAIL",
    );
  });

  it("fails on a script placed anywhere under apps/web/dist/client/ outside assets/", () => {
    const t = makeTree({
      "package.json": JSON.stringify({
        "size-limit": [
          { path: "apps/web/dist/client/assets/controls-*.js", gzip: true, limit: "7 kB" },
          { path: "apps/web/dist/client/assets/controls-*.js", brotli: true, limit: "7 kB" },
        ],
      }),
      "apps/web/dist/client/assets/controls-12345678.js": "export const a=1;",
      "apps/web/dist/client/sw.js": "self.addEventListener('fetch',()=>{});",
      "apps/web/dist/client/nested/helper.mjs": "export const b=2;",
    });
    cleanups.push(t.cleanup);
    const result = evaluateAssetCoverage(t.root);
    expect(result.ok).toBe(false);
    const out = result.lines.join("\n");
    expect(out).toContain("apps/web/dist/client/sw.js: not covered by size-limit (gzip and Brotli): FAIL");
    expect(out).toContain("apps/web/dist/client/nested/helper.mjs: not covered by size-limit (gzip and Brotli): FAIL");
  });
});
