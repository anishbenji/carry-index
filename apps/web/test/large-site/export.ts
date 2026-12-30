import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { DrawingInputs, PublicCatalogue } from "@cj/schema";
import type { LargeList } from "./names.ts";
import { copied, folderOf, inList, syntheticCode, syntheticSlug } from "./names.ts";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const args = process.argv.slice(2);
const exported = spawnSync("bun", [`${root}packages/pipeline/src/cli/export.ts`, ...args], {
  stdio: ["ignore", "ignore", "inherit"],
});
if (exported.status !== 0) process.exit(1);
const [out = "", , drawingsFile = ""] = args;
const catalogue = JSON.parse(readFileSync(out, "utf8")) as PublicCatalogue;
// What the build is handed of the drawings: the real ones, and those of each copy.
const inputs = drawingsFile ? (JSON.parse(readFileSync(drawingsFile, "utf8")) as DrawingInputs) : undefined;
const [declared, measures] = [[...(inputs?.declared ?? [])], { ...inputs?.measures }];
const count = Number(process.env.LARGE_LIST_COUNT);
const list = (process.env.LARGE_LIST ?? "backpacks") as LargeList;
// Each count is a list size the evidence needs exactly (21 the fewest numbered pages), with
// at least one synthetic copy so the copied drawings are built too: a real catalogue that large leaves its last
// backpacks out.
const real = catalogue.models.filter(inList(list));
// Both routes need the requested count, including after the catalogue adds other fabrics.
const wanted = real.filter((m) => list === "slings" || m.builds.some((b) => b.fabric === "uhmwpe"));
// The UHMWPE bags have the most versions, so a short list keeps those with the fewest; its first page then holds cards as
// long as a published page's. From 30 bags every published one is in.
const kept =
  list === "slings"
    ? wanted.slice(0, count - 1)
    : [...wanted].sort((a, b) => a.builds.length - b.builds.length).slice(0, Math.ceil(count * 0.7));
const published = wanted.filter((m) => kept.includes(m));
const left = new Set(real.filter((m) => !published.includes(m)).map(({ slug }) => slug));
catalogue.models = catalogue.models.filter(({ slug }) => !left.has(slug));
catalogue.listing = catalogue.listing.filter(({ slug }) => !left.has(slug));
for (let n = published.length + 1; n <= count; n++) {
  const from = copied(published, n, count);
  if (!from) throw new Error("no published bag to copy");
  const name = (slug: string) => `synthetic-${n}-${slug}`;
  const spread = ((n * 37) % 13) * 25 - 150;
  const grams = list === "backpacks" ? spread : n === count ? 3000 : Math.max(0, spread);
  const code = syntheticCode(n);
  const drawings = from.drawings.map((drawing) => ({
    ...drawing,
    file: drawing.file.replace(/drawings\/[^/]+\/sketch\/.*?-sketch-/, `drawings/${code}/sketch/${code}-sketch-`),
  }));
  declared.push({ slug: syntheticSlug(n), drawings });
  const measured = measures[folderOf(from) ?? ""];
  if (measured) measures[code] = measured;
  catalogue.models.push({
    ...from,
    slug: syntheticSlug(n),
    name: `Synthetic Pack ${n}`,
    brand: `Example Maker ${String.fromCharCode(65 + (n % 26))}`,
    drawings,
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
if (inputs) writeFileSync(drawingsFile, JSON.stringify({ ...inputs, declared, measures } satisfies DrawingInputs));
