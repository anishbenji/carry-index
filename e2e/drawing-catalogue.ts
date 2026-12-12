import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadDrawings } from "../apps/web/build/drawings.ts";
import type { PublicModel } from "../packages/schema/src/public.ts";

/** The approved public view manifest, through the same exporter and drawing loader as the build. */
export function exportedDrawingSets() {
  const repo = fileURLToPath(new URL("../", import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), "cj-drawing-views-"));
  try {
    const out = join(dir, "catalogue.json");
    execFileSync("bun", [`${repo}packages/pipeline/src/cli/export.ts`, out], {
      stdio: ["ignore", "ignore", "inherit"],
    });
    const models = (JSON.parse(readFileSync(out, "utf8")) as { models: PublicModel[] }).models;
    return loadDrawings(repo, models).sets;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
