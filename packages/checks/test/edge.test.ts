import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import { evaluateEachFileSizes, evaluateEdgeSizes } from "../src/edge.ts";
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

// 35 r18, P2: a row with `gzip: false, brotli: false` (the WOFF2 font, already Brotli inside) is measured as stored,
// as size-limit measures it; recompressing incompressible bytes would add a header and fail a file under its limit.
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
