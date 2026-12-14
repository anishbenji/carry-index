import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CATALOGUE_ENV } from "./drawing-catalogue.ts";

const REPO = fileURLToPath(new URL("../", import.meta.url));

export default function globalSetup() {
  const dir = mkdtempSync(join(tmpdir(), "cj-e2e-catalogue-"));
  const out = join(dir, "catalogue.json");
  try {
    execFileSync("bun", [`${REPO}packages/pipeline/src/cli/export.ts`, out], {
      stdio: ["ignore", "ignore", "inherit"],
    });
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
  process.env[CATALOGUE_ENV] = out;
  return () => {
    delete process.env[CATALOGUE_ENV];
    rmSync(dir, { recursive: true, force: true });
  };
}
