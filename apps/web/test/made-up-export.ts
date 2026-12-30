// The made-up catalogue of fixtures.ts as the pipeline would export it, for tests of the build's own rules.
import { writeFileSync } from "node:fs";
import { REAL_INPUTS } from "./drawing-tables.ts";
import { CATALOGUE } from "./fixtures.ts";

const [out = "", inputs = "", drawings = ""] = process.argv.slice(2);
writeFileSync(out, JSON.stringify(CATALOGUE));
if (inputs) writeFileSync(inputs, "[]");
if (drawings) writeFileSync(drawings, JSON.stringify(REAL_INPUTS));
