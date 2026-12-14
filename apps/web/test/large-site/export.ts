import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { PublicCatalogue } from "@cj/schema";
import { syntheticCode, syntheticSlug } from "./names.ts";

/**
 * The catalogue export of a test site with a long `/backpacks` (`build.ts`): the published catalogue, with
 * synthetic backpacks added until there are `LARGE_LIST_COUNT`. Each takes the shape of a published one, so its card is as
 * long as a real one, with a name, maker, weight and volume of its own.
 */
const root = fileURLToPath(new URL("../../../../", import.meta.url));
const args = process.argv.slice(2);
const exported = spawnSync("bun", [`${root}packages/pipeline/src/cli/export.ts`, ...args], {
  stdio: ["ignore", "ignore", "inherit"],
});
if (exported.status !== 0) process.exit(1);
const [out = ""] = args;
const catalogue = JSON.parse(readFileSync(out, "utf8")) as PublicCatalogue;
const published = catalogue.models.filter(({ category, builds }) => category === "backpack" && builds.length > 0);
const count = Number(process.env.LARGE_LIST_COUNT);
for (let n = published.length + 1; n <= count; n++) {
  const from = published[(n * 5) % published.length];
  if (!from) throw new Error("no published backpack to copy");
  const name = (slug: string) => `synthetic-${n}-${slug}`;
  const grams = ((n * 37) % 13) * 25 - 150;
  catalogue.models.push({
    ...from,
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
