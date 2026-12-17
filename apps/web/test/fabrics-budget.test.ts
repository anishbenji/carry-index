// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";
import { expect, it, vi } from "vitest";
import { compressed, largestPassingSize, loadRouteBudgets } from "../../../packages/checks/src/route-budgets.ts";
import { postOf } from "../build/journal.ts";
import * as inputs from "../build/load-site.ts";
import config from "../vite.config.ts";

it("keeps /fabrics within the learn budget with Journal in both menus", async () => {
  const root = join(import.meta.dirname, "..");
  const result = loadRouteBudgets(join(root, "../.."));
  if (!result.ok) throw new Error(result.problems.join("\n"));
  const learn = result.budgets.routeTypes.learn;
  if (!learn) throw new Error("missing learn budget");
  const dir = mkdtempSync(join(tmpdir(), "fabrics-budget-"));
  const outDir = join(dir, "client");
  const original = inputs.loadSite;
  // Enable the real menu and stylesheet without publishing a synthetic route or needing its sharing card.
  const spy = vi.spyOn(inputs, "loadSite").mockImplementation((...args) => {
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
  try {
    await build({ ...config, root, configFile: false, logLevel: "error", build: { ...config.build, outDir } });
    const html = readFileSync(join(outDir, "fabrics.html"), "utf8");
    expect(html.match(/href="\/journal"/g)).toHaveLength(2);
    const { gzip, brotli } = compressed(html);
    expect(Math.max(gzip, brotli)).toBeLessThanOrEqual(largestPassingSize(learn));
  } finally {
    spy.mockRestore();
    rmSync(dir, { recursive: true, force: true });
  }
}, 60_000);
