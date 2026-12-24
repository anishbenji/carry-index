// Real backpacks, just enough for a list of more than one page, all in UHMWPE and only one of them drawn: its nylon
// version is 520 mm tall and its UHMWPE one 450 mm, so the UHMWPE list draws it at a height no card on /backpacks has.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { PublicCatalogue } from "@cj/schema";
import { CARDS_IN_HTML, isBackpack } from "../build/later-cards.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const args = process.argv.slice(2);
const exported = spawnSync("bun", [`${root}packages/pipeline/src/cli/export.ts`, ...args], {
  stdio: ["ignore", "ignore", "inherit"],
});
if (exported.status !== 0) process.exit(1);
const [out = ""] = args;
const catalogue = JSON.parse(readFileSync(out, "utf8")) as PublicCatalogue;
const all = catalogue.models.filter(isBackpack);
const drawn = all.find((model) => model.builds.length > 1 && model.drawings.length === 4);
if (!drawn) throw new Error("the catalogue has no drawn backpack with two versions");
const backpacks = [drawn, ...all.filter((model) => model !== drawn).slice(0, CARDS_IN_HTML + 1)];
catalogue.models = all.filter((model) => backpacks.includes(model));
for (const model of backpacks) {
  for (const build of model.builds) build.fabric = "uhmwpe";
  if (model !== drawn) model.drawings = [];
}
drawn.builds.forEach((build, i) => {
  if (i === 0) build.fabric = "nylon";
  if (build.dimensionsMm) build.dimensionsMm.height = i === 0 ? 520 : 450;
});
writeFileSync(out, JSON.stringify(catalogue));
