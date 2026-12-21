import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadSite, siteInputs } from "./load-site.ts";

/**
 * Writes, as a JSON array to the file named by the first argument, every page file the build emits, taken from the
 * build's own page list (`loadSite`), so a check that needs the site's pages without building it cannot drift from
 * what the build writes. The result goes to a file because the catalogue export logs to stdout.
 */
const out = process.argv[2];
if (!out) throw new Error("usage: bun apps/web/build/page-files.ts <output.json>");
const repo = fileURLToPath(new URL("../../../", import.meta.url).href);
const dir = mkdtempSync(join(tmpdir(), "cj-page-files-"));
try {
  const { pages } = loadSite(siteInputs(repo), join(dir, "catalogue.json"));
  writeFileSync(out, JSON.stringify(pages.map((page) => page.file)));
} finally {
  rmSync(dir, { recursive: true, force: true });
}
