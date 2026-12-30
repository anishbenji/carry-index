import { fileURLToPath } from "node:url";
import { runExport } from "./run-export.ts";

/**
 * `bun packages/pipeline/src/cli/export.ts <outFile> [<inputsFile> [<drawingsFile>]]`: validates the public catalogue and writes it as
 * JSON for the public site build, which reads that file and never this package's code (apps/web imports types only).
 * The file is a `PublicCatalogue` (`publicCatalogueSchema`); today's pages read it as the narrower `CatalogueExport`.
 * With `<inputsFile>`, also writes the data files it read, for the build graph; with `<drawingsFile>`, the drawings the
 * bags' records declare and what was measured in them (`DrawingInputs`), for the site build only. Exits non-zero on the first record
 * that fails its schema, printing one line that names the file and the field or place, never the text (`runExport`).
 * Prints where an ownership sentence, or a value with no covering source check, was left out (file and field only),
 * so the owner can decide about the data file.
 */
const repo = fileURLToPath(new URL("../../../../", import.meta.url));
process.exitCode = runExport(repo, process.argv.slice(2), { log: console.log, error: console.error });
