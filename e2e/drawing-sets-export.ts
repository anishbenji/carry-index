// The made-up bags of bags.ts as the pipeline would export them, with their airline results from the real airline data.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ONE_SET_BAGS, SET_BAGS } from "../apps/web/test/drawing-sets/bags.ts";
import { CATALOGUE } from "../apps/web/test/fixtures.ts";
import { buildFit } from "../packages/pipeline/src/airline-data.ts";
import type { PublicCatalogue } from "../packages/schema/src/public.ts";
import { publicCatalogueSchema } from "../packages/schema/src/public.ts";

const [out = "", inputs = ""] = process.argv.slice(2);
const models = process.env.DRAWING_SETS === "one" ? ONE_SET_BAGS : SET_BAGS;
const references = { ...CATALOGUE.references, reviews: [], launchCoverage: [] };
const catalogue: PublicCatalogue = publicCatalogueSchema.parse({ ...CATALOGUE, models, listing: [], references });
writeFileSync(out, JSON.stringify(catalogue));
if (inputs) writeFileSync(inputs, "[]");
buildFit(fileURLToPath(new URL("../", import.meta.url)), out, catalogue);
