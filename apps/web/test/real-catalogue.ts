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

/**
 * Vitest's global setup: exports the repository's own data once for all the test files that read it, since that reads
 * every bag's record. A rerun in watch mode exports it again, so that a changed record is never tested from old data.
 */
export default function setup(project: TestProject): () => void {
  const dir = mkdtempSync(join(tmpdir(), "real-catalogue-"));
  const file = join(dir, "catalogue.json");
  const exportData = () => {
    // The three files a site build asks for (`build/load-site.ts`), about a quarter of a second more than the catalogue
    // alone. They bring in the airline limits, so a mistake there stops every web test, as it stops the build.
    const files = [file, `${file}.inputs.json`, `${file}.drawings.json`];
    // So that a rerun whose export leaves one out fails, and never reads the last run's.
    for (const old of files) rmSync(old, { force: true });
    execFileSync("bun", [join(repo, "packages/pipeline/src/cli/export.ts"), ...files], {
      cwd: repo,
      stdio: ["ignore", "ignore", "inherit"],
    });
  };
  const remove = () => rmSync(dir, { recursive: true, force: true });
  try {
    exportData();
  } catch (error) {
    remove();
    throw error;
  }
  project.provide("catalogueFile", file);
  project.onTestsRerun(exportData);
  return remove;
}

/** The public catalogue of the repository's own data, the caller's own copy. */
export function catalogue(): PublicCatalogue {
  return JSON.parse(readFileSync(inject("catalogueFile"), "utf8")) as PublicCatalogue;
}
