// `bun build.ts <dir> [one]`: the site of bags.ts in <dir>/client, with every drawing set, or with one set a bag.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import solid from "@solidjs/vite-plugin";
import { build } from "vite";
import { minifyCss } from "../../build/minify-css.ts";
import { staticSite } from "../../build/static-site.ts";
import { BODY_CENTRES, DRAWINGS } from "../../src/drawings.ts";
import viteConfig from "../../vite.config.ts";
import { SETS, sketch } from "./bags.ts";

const [dir = "", kind = "sets"] = process.argv.slice(2);
if (!dir || (kind !== "sets" && kind !== "one")) {
  console.error("usage: build.ts <dir> [one]");
  process.exit(2);
}
process.env.DRAWING_SETS = kind;
const repo = fileURLToPath(new URL("../../../../", import.meta.url));
const app = `${repo}apps/web/`;
const inputs = `${dir}/inputs/`;
mkdirSync(`${inputs}data`, { recursive: true });
cpSync(`${repo}data/published-addresses.json`, `${inputs}data/published-addresses.json`);
for (const [key, { code }] of Object.entries(SETS)) {
  mkdirSync(`${inputs}drawings/${code}/sketch`, { recursive: true });
  const width = (view: string) => (/viewBox="0 0 (\d+)/.exec(sketch(key, view)) ?? [])[1];
  for (const view of ["front", "side", "back", "iso", "open"])
    writeFileSync(`${inputs}drawings/${code}/sketch/${code}-sketch-${view}.svg`, sketch(key, view));
  const middle = (view: string) => [Number(width(view)) / 2, Number(width(view))] as const;
  (DRAWINGS as Record<string, string>)[key] = code;
  (BODY_CENTRES as Record<string, object>)[code] = {
    front: middle("front"),
    side: middle("side"),
    back: middle("back"),
  };
}
const css = (name: string) => minifyCss(`${app}src/${name}`, readFileSync(`${app}src/${name}`));
const viewer = [viteConfig.plugins].flat(2).filter((p) => p && "name" in p && p.name === "cj-viewer-style");

await build({
  ...viteConfig,
  root: app,
  configFile: false,
  logLevel: "warn",
  build: { ...viteConfig.build, outDir: `${dir}/client`, emptyOutDir: true },
  // No moduleGraph check, as in large-site/build.ts: the inputs are in a temporary folder and are never deployed.
  plugins: [
    solid(),
    staticSite({
      root: app,
      exporter: `${repo}e2e/drawing-sets-export.ts`,
      headers: `${app}public/_headers`,
      repo: inputs,
      allowedScripts: ["controls", "listing", "bags"],
      fitCss: { summary: css("fit.css"), rules: css("airlines.css") },
    }),
    ...viewer,
  ],
});
