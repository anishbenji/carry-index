// The real export with synthetic two-version backpacks added while it has none after /backpacks' full cards.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { PublicCatalogue } from "@cj/schema";
import { CARDS_IN_HTML } from "../build/later-cards.ts";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const args = process.argv.slice(2);
const exported = spawnSync("bun", [`${root}packages/pipeline/src/cli/export.ts`, ...args], {
  stdio: ["ignore", "ignore", "inherit"],
});
if (exported.status !== 0) process.exit(1);
const [out = ""] = args;
const catalogue = JSON.parse(readFileSync(out, "utf8")) as PublicCatalogue;
const backpacks = catalogue.models.filter(({ category, builds }) => category === "backpack" && builds.length > 0);
const from = backpacks[0];
const first = from?.builds[0];
if (!from || !first) throw new Error("no published backpack to copy");
// Heavier than every real bag, so they come last in a listing, lightest first, and after its full cards.
const heaviest = Math.max(...catalogue.models.flatMap(({ builds }) => builds.map(({ weightGrams }) => weightGrams)));
// A few past the full cards and well within one page (MAX_ON_PAGE); a list already past its full cards stays as it is.
const added = backpacks.length > CARDS_IN_HTML ? 0 : Math.max(3, CARDS_IN_HTML + 2 - backpacks.length);
for (let n = 1; n <= added; n++) {
  const slug = `synthetic-later-${n}`;
  const versions = ["a", "b"].map((key, i) => ({
    slug: `${slug}-${key}`,
    shortName: `Version ${key.toUpperCase()}`,
    weightGrams: heaviest + 100 * n + 50 * i,
  }));
  catalogue.models.push({
    ...from,
    slug,
    name: `Synthetic Later ${n}`,
    brand: "Example Maker",
    drawings: [],
    builds: versions.map((version) => ({
      ...first,
      ...version,
      name: `Synthetic Later ${n} ${version.shortName}`,
      imperialWeight: { pounds: Math.round(version.weightGrams / 4.536) / 100, asPrinted: null, converted: true },
      otherBuilds: versions
        .filter((other) => other.slug !== version.slug)
        .map((other) => ({
          ...other,
          name: `Synthetic Later ${n} ${other.shortName}`,
          differenceGrams: other.weightGrams - version.weightGrams,
          converted: false,
          imperialWeight: { pounds: Math.round(other.weightGrams / 4.536) / 100, asPrinted: null, converted: true },
          comparisonOnly: false,
        })),
    })),
  });
}
writeFileSync(out, JSON.stringify(catalogue));
