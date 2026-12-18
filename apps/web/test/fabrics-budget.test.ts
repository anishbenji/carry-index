// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { BROTLI_EDGE_MARGIN_BYTES } from "../../../packages/checks/src/edge.ts";
import { compressed, largestPassingSize, loadRouteBudgets } from "../../../packages/checks/src/route-budgets.ts";
import { postOf } from "../build/journal.ts";
import * as inputs from "../build/load-site.ts";
import config from "../vite.config.ts";

// Cloudflare's edge Brotli output varies by ~80 B; keep at least 150 B under the 14,000 B learn budget.
const EDGE_MARGIN_LIMIT = 13_850;

const root = join(import.meta.dirname, "..");
let dir = "";
let outDir = "";
let spy: ReturnType<typeof vi.spyOn> | undefined;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "fabrics-budget-"));
  outDir = join(dir, "client");
  const original = inputs.loadSite;
  // Enable the real menu and stylesheet without publishing a synthetic route or needing its sharing card.
  spy = vi.spyOn(inputs, "loadSite").mockImplementation((...args) => {
    const site = original(...args);
    if (!site.journal.posts.length) {
      site.journal.posts.push(
        postOf({
          slug: "example-post",
          title: "Example",
          date: "2026-12-23",
          description: "Example post.",
          body: "Text.",
        }),
      );
    }
    return site;
  });
  await build({ ...config, root, configFile: false, logLevel: "error", build: { ...config.build, outDir } });
}, 60_000);

afterAll(() => {
  spy?.mockRestore();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

it("keeps /fabrics within the learn budget with Journal in both menus", () => {
  const result = loadRouteBudgets(join(root, "../.."));
  if (!result.ok) throw new Error(result.problems.join("\n"));
  const learn = result.budgets.routeTypes.learn;
  if (!learn) throw new Error("missing learn budget");
  const html = readFileSync(join(outDir, "fabrics.html"), "utf8");
  expect(html.match(/href="\/journal"/g)).toHaveLength(2);
  const { gzip, brotli } = compressed(html);
  expect(Math.max(gzip, brotli)).toBeLessThanOrEqual(largestPassingSize(learn));
});

it("keeps /fabrics at most 13,850 B in gzip and Brotli with Journal in both menus", () => {
  const html = readFileSync(join(outDir, "fabrics.html"), "utf8");
  expect(html.match(/href="\/journal"/g)).toHaveLength(2);
  const { gzip, brotli } = compressed(html);
  // compressed() already adds the edge margin to Brotli; the limit is on the built bytes.
  const built = brotli - BROTLI_EDGE_MARGIN_BYTES;
  expect(Math.max(gzip, built), `gzip ${gzip} B, built brotli ${built} B`).toBeLessThanOrEqual(EDGE_MARGIN_LIMIT);
});

it("keeps /fabrics/ultra at most 13,850 B in gzip and Brotli with Journal in both menus", () => {
  const html = readFileSync(join(outDir, "fabrics/ultra.html"), "utf8");
  expect(html.match(/href="\/journal"/g)).toHaveLength(2);
  const { gzip, brotli } = compressed(html);
  // compressed() already adds the edge margin to Brotli; the limit is on the built bytes.
  const built = brotli - BROTLI_EDGE_MARGIN_BYTES;
  expect(Math.max(gzip, built), `gzip ${gzip} B, built brotli ${built} B`).toBeLessThanOrEqual(EDGE_MARGIN_LIMIT);
});
