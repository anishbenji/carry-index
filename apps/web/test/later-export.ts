// The made-up catalogue of fixtures.ts with two-version backpacks added, enough to reach past /backpacks' full cards.
import { writeFileSync } from "node:fs";
import { CARDS_IN_HTML } from "../build/later-cards.ts";
import { REAL_INPUTS } from "./drawing-tables.ts";
import { CATALOGUE } from "./fixtures.ts";

const [out = "", inputs = "", drawings = ""] = process.argv.slice(2);
if (inputs) writeFileSync(inputs, "[]");
if (drawings) writeFileSync(drawings, JSON.stringify(REAL_INPUTS));
const catalogue = structuredClone(CATALOGUE);
const backpacks = catalogue.models.filter(({ category, builds }) => category === "backpack" && builds.length > 0);
const from = backpacks[0];
const first = from?.builds[0];
if (!from || !first) throw new Error("no made-up backpack to copy");
// Heavier than every bag above, so they come last in a listing, lightest first, and after its full cards.
const heaviest = Math.max(...catalogue.models.flatMap(({ builds }) => builds.map(({ weightGrams }) => weightGrams)));
// At least a few, and enough to reach past the full cards.
const added = Math.max(3, CARDS_IN_HTML + 2 - backpacks.length);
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
