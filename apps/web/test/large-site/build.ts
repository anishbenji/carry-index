import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { PublicCatalogue } from "@cj/schema";
import solid from "@solidjs/vite-plugin";
import { build } from "vite";
import { loadDrawings } from "../../build/drawings.ts";
import { isBackpack } from "../../build/later-cards.ts";
import { loadRenderer, staticSite } from "../../build/static-site.ts";
import { drawingScales } from "../../src/drawing-scale.ts";
import { BODY_BOXES, BODY_CENTRES, DRAWINGS, LISTING_FIT, SCALED_VIEWS } from "../../src/drawings.ts";
import viteConfig from "../../vite.config.ts";
import { syntheticCode, syntheticSlug } from "./names.ts";

const [count = "", dir = ""] = process.argv.slice(2);
if (!/^\d\d$/.test(count) || !dir) {
  console.error("usage: build.ts <count> <dir>");
  process.exit(2);
}
const repo = fileURLToPath(new URL("../../../../", import.meta.url));
const app = `${repo}apps/web/`;
const inputs = `${dir}/inputs/`;
mkdirSync(inputs, { recursive: true });
for (const path of ["drawings", "content/materials", "data/published-addresses.json"])
  cpSync(`${repo}${path}`, `${inputs}${path}`, {
    recursive: true,
    filter: (source) => !/raw source images|gemini-inputs|generator/.test(source),
  });

process.env.LARGE_LIST_COUNT = count;

const published = Object.keys(DRAWINGS).length;
const own = <T>(table: Readonly<Record<string, T>>) => table as Record<string, T>;
const from = `${dir}/catalogue.json`;
const exported = spawnSync("bun", [`${app}test/large-site/export.ts`, from], { stdio: "inherit", env: process.env });
if (exported.status !== 0) process.exit(1);
const catalogue = JSON.parse(readFileSync(from, "utf8")) as PublicCatalogue;
const models = catalogue.models.filter(isBackpack);
const originals = models.filter(({ slug }) => !slug.startsWith("synthetic-pack-"));
for (let n = originals.length + 1; n <= Number(count); n++) {
  const original = originals[(n * 5) % originals.length];
  const code = original && DRAWINGS[original.slug];
  if (!code) continue;
  const copy = syntheticCode(n);
  for (const view of ["front", "side", "back", "iso"]) {
    const source = `${inputs}drawings/${code}/sketch/${code}-sketch-${view}.svg`;
    if (!existsSync(source)) continue;
    mkdirSync(`${inputs}drawings/${copy}/sketch`, { recursive: true });
    cpSync(source, `${inputs}drawings/${copy}/sketch/${copy}-sketch-${view}.svg`);
  }
  own(DRAWINGS)[syntheticSlug(n)] = copy;
  const boxes = BODY_BOXES[code];
  if (boxes) own(BODY_BOXES)[copy] = boxes;
  const centres = BODY_CENTRES[code];
  if (centres) own(BODY_CENTRES)[copy] = centres;
  const scaled = SCALED_VIEWS[code];
  if (scaled) own(SCALED_VIEWS)[copy] = scaled;
  const fit = LISTING_FIT[code];
  if (fit) own(LISTING_FIT)[copy] = fit;
}
if (Object.keys(DRAWINGS).length <= published) throw new Error("no synthetic drawings");

await build({
  ...viteConfig,
  root: app,
  configFile: false,
  logLevel: "warn",
  build: { ...viteConfig.build, outDir: `${dir}/client`, emptyOutDir: true },
  // Omit moduleGraph check: synthetic inputs sit in temp dir outside the repo and are never deployed.
  plugins: [
    solid(),
    staticSite({
      testWithoutBagSheet: true,
      root: app,
      exporter: `${app}test/large-site/export.ts`,
      headers: `${app}public/_headers`,
      repo: inputs,
      allowedScripts: ["controls", "listing", "bags"],
      notes: `${inputs}content/materials`,
    }),
  ],
});

const { render } = await loadRenderer(app);
const { sets } = loadDrawings(inputs, catalogue.models);
const whole = render({
  kind: "backpacks",
  models,
  drawings: sets,
  drawingScales: drawingScales(catalogue.models, sets),
  references: catalogue.references,
});
const LIST = /<ol class="cards"[\s\S]*?<\/ol>/;
const list = LIST.exec(whole)?.[0];
if (!list) throw new Error("the whole page has no list");
writeFileSync(
  `${dir}/whole.html`,
  readFileSync(`${dir}/client/backpacks.html`, "utf8").replace(LIST, () => list),
);
