import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { PublicCatalogue } from "@cj/schema";
import { readPublicExport } from "../public.ts";
import { writeAtomically } from "../write.ts";

/**
 * `bun packages/pipeline/src/cli/export.ts <outFile>`: validates the public catalogue and writes it as JSON for the
 * public site build, which reads that file and never this package's code (apps/web imports types only). The file is
 * a `PublicCatalogue` (`publicCatalogueSchema`); today's pages read it as the narrower `CatalogueExport`. Exits
 * non-zero, naming the file and field, on the first record that fails its schema. Prints where an ownership sentence
 * was left out (file and field only), so the owner can decide about the data file.
 */
const [out, ...rest] = process.argv.slice(2);
if (out === undefined || out === "" || out.startsWith("-") || rest.length > 0) {
  console.error("usage: export.ts <outFile>");
  process.exit(2);
}
const repo = fileURLToPath(new URL("../../../../", import.meta.url));
const data: PublicCatalogue = readPublicExport(repo, ({ file, field }) =>
  console.log(`catalogue export: left out an ownership sentence: ${file} ${field}`),
);
writeAtomically(resolve(out), `${JSON.stringify(data, null, 2)}\n`);
const builds = data.models.reduce((n, model) => n + model.builds.length, 0);
const listed = data.listing.reduce((n, model) => n + model.builds.length, 0);
console.log(`catalogue export: ${data.models.length} models, ${builds} builds, ${listed} in the section listing`);
