// `bun build.ts <dir>`: the site of bags.ts in <dir>/client.
import { cpSync, mkdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import solid from "@solidjs/vite-plugin";
import { build } from "vite";
import { minifyCss } from "../../build/minify-css.ts";
import { staticSite } from "../../build/static-site.ts";
import { STATE_LENGTHS } from "../../src/drawing-decisions.ts";
import viteConfig from "../../vite.config.ts";
import { LENGTHS } from "./bags.ts";
import { writeDrawings } from "./inputs.ts";

const [dir = ""] = process.argv.slice(2);
if (!dir) {
  console.error("usage: build.ts <dir>");
  process.exit(2);
}
const repo = fileURLToPath(new URL("../../../../", import.meta.url));
const app = `${repo}apps/web/`;
const inputs = `${dir}/inputs/`;
mkdirSync(`${inputs}data`, { recursive: true });
cpSync(`${repo}data/published-addresses.json`, `${inputs}data/published-addresses.json`);
writeDrawings(inputs);
Object.assign(STATE_LENGTHS, LENGTHS);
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
