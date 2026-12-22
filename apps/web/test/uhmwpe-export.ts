// The real export with exactly UHMWPE_TOTAL backpacks in UHMWPE, so their drawings, shapes and versions are real ones.
// Backpacks named in UHMWPE_ADD join the list before any other.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { PublicCatalogue } from "@cj/schema";
import { fabricLists, isBackpack } from "../build/later-cards.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const args = process.argv.slice(2);
const exported = spawnSync("bun", [`${root}packages/pipeline/src/cli/export.ts`, ...args], {
  stdio: ["ignore", "ignore", "inherit"],
});
if (exported.status !== 0) process.exit(1);
const [out = ""] = args;
const catalogue = JSON.parse(readFileSync(out, "utf8")) as PublicCatalogue;
const total = Number(process.env.UHMWPE_TOTAL);
const listed = (fabricLists(catalogue.models)[0]?.models ?? []).map(({ slug }) => slug);
const others = catalogue.models.filter((model) => isBackpack(model) && !listed.includes(model.slug));
const first = process.env.UHMWPE_ADD?.split(",") ?? [];
const unknown = first.filter((slug) => !others.some((model) => model.slug === slug));
if (unknown.length > 0) throw new Error(`UHMWPE_ADD names no other backpack: ${unknown.join(", ")}`);
const wanted = [...new Set([...listed, ...first, ...others.map(({ slug }) => slug)])].slice(0, total);
if (wanted.length < total) throw new Error(`the catalogue has only ${wanted.length} backpacks`);
for (const model of catalogue.models.filter(isBackpack)) {
  const kept = wanted.includes(model.slug);
  if (kept === listed.includes(model.slug)) continue;
  for (const build of model.builds) if (kept || build.fabric === "uhmwpe") build.fabric = kept ? "uhmwpe" : "nylon";
}
writeFileSync(out, JSON.stringify(catalogue));
