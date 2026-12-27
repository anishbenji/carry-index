import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PublicCatalogue } from "@cj/schema";

const repo = join(import.meta.dirname, "../../..");

/** The public catalogue of the repository's own data, exported afresh. */
export function catalogue(): PublicCatalogue {
  const dir = mkdtempSync(join(tmpdir(), "fabric-places-"));
  try {
    const file = join(dir, "catalogue.json");
    execFileSync("bun", [join(repo, "packages/pipeline/src/cli/export.ts"), file], { cwd: repo });
    return JSON.parse(readFileSync(file, "utf8")) as PublicCatalogue;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
