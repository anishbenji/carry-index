import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PublicCatalogue } from "@cj/schema";
import { inject } from "vitest";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  interface ProvidedContext {
    catalogueFile: string;
  }
}

const repo = join(import.meta.dirname, "../../..");

/** Vitest's global setup: exports the repository's own data once a run, since that reads every bag's record. */
export default function setup(project: TestProject): () => void {
  const dir = mkdtempSync(join(tmpdir(), "real-catalogue-"));
  const remove = () => rmSync(dir, { recursive: true, force: true });
  try {
    const file = join(dir, "catalogue.json");
    execFileSync("bun", [join(repo, "packages/pipeline/src/cli/export.ts"), file], {
      cwd: repo,
      stdio: ["ignore", "ignore", "inherit"],
    });
    project.provide("catalogueFile", file);
  } catch (error) {
    remove();
    throw error;
  }
  return remove;
}

/** The public catalogue of the repository's own data, the caller's own copy. */
export function catalogue(): PublicCatalogue {
  return JSON.parse(readFileSync(inject("catalogueFile"), "utf8")) as PublicCatalogue;
}
