import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { PublicCatalogue } from "@cj/schema";
import { syntheticCode, syntheticSlug } from "./names.ts";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const args = process.argv.slice(2);
const exported = spawnSync("bun", [`${root}packages/pipeline/src/cli/export.ts`, ...args], {
  stdio: ["ignore", "ignore", "inherit"],
});
if (exported.status !== 0) process.exit(1);
const [out = ""] = args;
const catalogue = JSON.parse(readFileSync(out, "utf8")) as PublicCatalogue;
const variant = process.env.LARGE_LIST_VARIANT;
// Keep the size fixtures at the same starting count as new fabrics join the live catalogue.
if (variant) catalogue.models = catalogue.listing.slice(0, 18);
const published = catalogue.models.filter(({ category, builds }) => category === "backpack" && builds.length > 0);
const count = Number(process.env.LARGE_LIST_COUNT);
for (let n = published.length + 1; n <= count; n++) {
  const from = published[(n * 5) % published.length];
  if (!from) throw new Error("no published backpack to copy");
  const name = (slug: string) => `synthetic-${n}-${slug}`;
  const grams = ((n * 37) % 13) * 25 - 150;
  catalogue.models.push({
    ...from,
    category: variant === "sling" ? "sling" : "backpack",
    slug: syntheticSlug(n),
    name: `Synthetic Pack ${n}`,
    brand: `Example Maker ${String.fromCharCode(65 + (n % 26))}`,
    drawings: from.drawings.map((drawing) => ({
      ...drawing,
      file: drawing.file.replace(/drawings\/[^/]+\/sketch\/.*?-sketch-/, () => {
        const code = syntheticCode(n);
        return `drawings/${code}/sketch/${code}-sketch-`;
      }),
    })),
    builds: from.builds.map((build) => ({
      ...build,
      fabric: variant === "x-pac" ? "x-pac" : build.fabric,
      slug: name(build.slug),
      name: `Synthetic Pack ${n} ${build.shortName}`,
      weightGrams: build.weightGrams + grams,
      imperialWeight: {
        pounds: Math.round((build.weightGrams + grams) / 4.536) / 100,
        asPrinted: null,
        converted: true,
      },
      otherBuilds: build.otherBuilds.map((other) => ({ ...other, slug: name(other.slug) })),
    })),
  });
}
writeFileSync(out, JSON.stringify(catalogue));
