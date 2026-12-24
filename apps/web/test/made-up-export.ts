// The made-up catalogue of fixtures.ts as the pipeline would export it, for tests of the build's own rules.
import { writeFileSync } from "node:fs";
import { CATALOGUE } from "./fixtures.ts";

const [out = "", inputs = ""] = process.argv.slice(2);
writeFileSync(out, JSON.stringify(CATALOGUE));
if (inputs) writeFileSync(inputs, "[]");
