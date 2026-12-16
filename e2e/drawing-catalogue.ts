import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadDrawings } from "../apps/web/build/drawings.ts";
import type { PublicModel } from "../packages/schema/src/public.ts";

export const CATALOGUE_ENV = "CJ_E2E_CATALOGUE";
const REPO = fileURLToPath(new URL("../", import.meta.url));

let cachedPath: string | undefined;
let cachedModels: readonly PublicModel[] | undefined;
let cachedListing: readonly PublicModel[] | undefined;
let cachedSets: ReturnType<typeof loadDrawings>["sets"] | undefined;

function parseModels(raw: string, source: string): readonly PublicModel[] {
  const parsed = JSON.parse(raw) as { models?: unknown; listing?: unknown };
  if (!Array.isArray(parsed.models)) {
    throw new Error(`${source}: expected a models array`);
  }
  cachedListing = Array.isArray(parsed.listing) ? (parsed.listing as PublicModel[]) : undefined;
  return parsed.models as PublicModel[];
}

export function exportedModels(): readonly PublicModel[] {
  const envPath = process.env[CATALOGUE_ENV];
  if (cachedModels !== undefined && cachedPath === envPath) return cachedModels;
  if (envPath !== undefined) {
    if (envPath === "") throw new Error(`${CATALOGUE_ENV} is empty`);
    cachedModels = parseModels(readFileSync(envPath, "utf8"), envPath);
    cachedPath = envPath;
    cachedSets = undefined;
    return cachedModels;
  }
  const dir = mkdtempSync(join(tmpdir(), "cj-e2e-export-"));
  try {
    const out = join(dir, "catalogue.json");
    execFileSync("bun", [`${REPO}packages/pipeline/src/cli/export.ts`, out], {
      stdio: ["ignore", "ignore", "inherit"],
    });
    cachedModels = parseModels(readFileSync(out, "utf8"), out);
    cachedPath = undefined;
    cachedSets = undefined;
    return cachedModels;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The UHMWPE section's bags and versions, as the catalogue export lists them for `/uhmwpe-backpacks`. */
export function exportedListing(): readonly PublicModel[] {
  exportedModels();
  if (cachedListing === undefined) throw new Error("the catalogue export has no listing");
  return cachedListing;
}

export function exportedDrawingSets() {
  const models = exportedModels();
  if (cachedSets === undefined) cachedSets = loadDrawings(REPO, [...models]).sets;
  return cachedSets;
}
