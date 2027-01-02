// The made-up bags of bags.ts as the pipeline would export them, with their airline results from the real airline data.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { FLAT_BAG, FRONT_BACK_BAG, LEVELS_BAG, SET_BAGS, STATE_BAG } from "../apps/web/test/drawing-sets/bags.ts";
import { madeUpInputs } from "../apps/web/test/drawing-sets/inputs.ts";
import { CATALOGUE } from "../apps/web/test/fixtures.ts";
import { buildFit } from "../packages/pipeline/src/airline-data.ts";
import type { PublicCatalogue } from "../packages/schema/src/public.ts";
import { publicCatalogueSchema } from "../packages/schema/src/public.ts";

const [out = "", inputs = "", drawings = ""] = process.argv.slice(2);
const references = { ...CATALOGUE.references, reviews: [], launchCoverage: [] };
const catalogue: PublicCatalogue = publicCatalogueSchema.parse({
  ...CATALOGUE,
  models: [...SET_BAGS, STATE_BAG, LEVELS_BAG, FLAT_BAG, FRONT_BACK_BAG],
  listing: [],
  references,
});
writeFileSync(out, JSON.stringify(catalogue));
if (inputs) writeFileSync(inputs, "[]");
if (drawings) writeFileSync(drawings, JSON.stringify(madeUpInputs(catalogue.models)));
buildFit(fileURLToPath(new URL("../", import.meta.url)), out, catalogue);
