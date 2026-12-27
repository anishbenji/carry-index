import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { sizesFile } from "../src/airline-sizes.ts";
import { seal } from "../src/seal.ts";
import { PUBLIC_SITE } from "../src/workers.ts";
import { minimalSite } from "./helpers.ts";

type Bags = Record<string, unknown[]>;
type Asset = { url: string; integrity: string };
interface Build {
  /** What the summary lists. */
  slugs: string[];
  /** The files of sizes, or none in a build from before the split. */
  parts?: Bags[];
  /** The bags the rules hold in such a build. */
  bags?: Bags;
  /** Changes the summary's references. */
  named?: (assets: { rules: Asset; sizes?: Asset[] }) => object;
  /** Files beside the build's own, and files it leaves out. */
  extra?: [kind: string, data: object][];
  without?: "summary" | "rules" | "sizes";
}

const size = [[5000, 4000, 2500], 1500, "2026-12-19"];
// Measured, not measured, then a repeat of the first.
const versions = [size, null, 0];
const counts = Array(4).fill([1, 0, 0, 0]);
const slugs = ["maker-pack-20l", "maker-pack-30l-tall", "maker-sling-6l", "other-tote", "other-duffel-45l"];
const holding = (names: string[]): Bags => Object.fromEntries(names.map((slug) => [slug, versions]));
/** `names` in the `count` files that should hold them. */
const split = (names: string[], count = 3) =>
  Array.from({ length: count }, (_, i) => holding(names.filter((slug) => sizesFile(slug, count) === i)));

async function sealed({ slugs, parts, bags, named = (assets) => assets, extra = [], without }: Build) {
  const files: Record<string, string> = {};
  const add = (kind: string, data: object): Asset => {
    const text = JSON.stringify(data);
    const digest = createHash("sha256").update(text).digest();
    const file = `assets/${kind}-${digest.toString("hex")}.json`;
    if (kind !== without) files[file] = text;
    return { url: `/${file}`, integrity: `sha256-${digest.toString("base64")}` };
  };
  add("summary", {
    css: "",
    words: Array(15).fill("x"),
    models: Object.fromEntries(slugs.map((slug) => [slug, [counts, null, counts]])),
    ...named({
      rules: add("rules", { css: "", help: "", rows: [], ...(bags && { bags }) }),
      ...(parts && { sizes: parts.map((part) => add("sizes", part)) }),
    }),
  });
  for (const [kind, data] of extra) add(kind, data);
  const site = minimalSite(files);
  try {
    const result = await seal(site.root, PUBLIC_SITE);
    return result.ok ? [] : result.problems.map(({ path, rule }) => `${rule} ${path.replace(/-[0-9a-f]{64}/, "")}`);
  } finally {
    site.cleanup();
  }
}

it("seals the airline files of a build from before or after the sizes had files of their own", async () => {
  expect(await sealed({ slugs, parts: split(slugs) })).toEqual([]);
  // Two files with no bag have the same bytes, so the summary names one file twice.
  expect(await sealed({ slugs: slugs.slice(0, 1), parts: split(slugs.slice(0, 1)) })).toEqual([]);
  expect(await sealed({ slugs, bags: holding(slugs) })).toEqual([]);
});

const parts = split(slugs);
const swapped = [parts[1], parts[0], parts[2]] as Bags[];
const inFile = (i: number, bags: Bags) => parts.map((part, at) => (at === i ? { ...part, ...bags } : part));
const others = (slug: string) => (sizesFile(slug, 3) + 1) % 3;
const [first = ""] = slugs;
const wrong = { url: `/assets/sizes-${"a".repeat(64)}.json`, integrity: `sha256-${"a".repeat(43)}=` };

for (const [what, build, ...kinds] of [
  ["a file of sizes the summary does not name", { slugs, parts, extra: [["sizes", { stray: versions }]] }, "sizes"],
  ["a second rules file", { slugs, parts, extra: [["rules", { css: "x", help: "", rows: [] }]] }, "rules"],
  ["rules and sizes with no summary", { slugs, parts, without: "summary" }, "rules", "sizes"],
  ["a summary whose rules are missing", { slugs, parts, without: "rules" }, "rules"],
  ["a summary whose sizes are missing", { slugs, parts, without: "sizes" }, "sizes"],
  ["rules without bags beside a summary that names no sizes", { slugs }, "rules"],
  ["an empty catalogue's rules without bags beside such a summary", { slugs: [] }, "rules"],
  ["rules with bags beside a summary that names sizes", { slugs, parts, bags: holding(slugs) }, "rules"],
  ["bags in the wrong files", { slugs, parts: swapped }, "sizes"],
  ["a bag in two files", { slugs, parts: inFile(others(first), holding([first])) }, "sizes"],
  ["a bag with no sizes", { slugs, parts: split(slugs.slice(1)) }, "sizes"],
  ["a bag with no sizes in a build from before the split", { slugs, bags: holding(slugs.slice(1)) }, "rules"],
  ...(
    [
      ["with a version fewer than the summary lists", [size, null]],
      ["with a version more than the summary lists", [size, null, 0, 0]],
      ["with no size for a version the summary counts", [size, null, null]],
      ["with a size for a version the summary has none for", [size, 0, 0]],
      ["whose missing version is in another place", [null, size, 1]],
    ] as [string, unknown[]][]
  ).flatMap(([what, wrong]) => [
    [`a bag ${what}`, { slugs, parts: inFile(sizesFile(first, 3), { [first]: wrong }) }, "sizes"],
    [`a bag ${what}, before the split`, { slugs, bags: { ...holding(slugs), [first]: wrong } }, "rules"],
  ]),
  ["sizes of a bag the summary does not list", { slugs: slugs.slice(1), parts }, "sizes"],
  [
    "an integrity that is not the file's",
    {
      slugs,
      parts,
      named: ({ rules, sizes }) => ({ rules, sizes: sizes?.map((a) => ({ ...a, integrity: wrong.integrity })) }),
    },
    "sizes",
  ],
  [
    "a rules integrity that is not the file's",
    { slugs, parts, named: ({ rules, sizes }) => ({ rules: { ...rules, integrity: wrong.integrity }, sizes }) },
    "rules",
  ],
] as [string, Build, ...string[]][])
  it(`refuses ${what}`, async () => {
    const problems = await sealed(build);
    expect(problems.length).toBeGreaterThan(0);
    expect(new Set(problems)).toEqual(new Set(kinds.map((kind) => `airline-files assets/${kind}.json`)));
  });

it("refuses a file whose name is not its digest", async () => {
  const text = JSON.stringify({ css: "", words: Array(15).fill("x"), models: {}, rules: wrong });
  const path = `assets/summary-${"b".repeat(64)}.json`;
  const site = minimalSite({ [path]: text.replace("/assets/sizes-", "/assets/rules-") });
  try {
    const result = await seal(site.root, PUBLIC_SITE);
    expect(result.ok ? [] : result.problems).toContainEqual({ path, rule: "airline-files" });
  } finally {
    site.cleanup();
  }
});
