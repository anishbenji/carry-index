// The site as `vite build` makes it, with exactly CARDS_IN_HTML backpacks in UHMWPE however many are published.
import { build } from "vite";
import { CARDS_IN_HTML } from "../src/routes.ts";
import config, { siteOptions } from "../vite.config.ts";
import { sitePlugins } from "./site-plugins.ts";

const [outDir = ""] = process.argv.slice(2);
if (!outDir) throw new Error("usage: one-page-build.ts <out folder>");
process.env.UHMWPE_TOTAL = String(CARDS_IN_HTML);
await build({
  ...config,
  root: siteOptions.root,
  configFile: false,
  logLevel: "error",
  plugins: sitePlugins({ ...siteOptions, exporter: `${siteOptions.root}test/uhmwpe-export.ts` }),
  build: { ...config.build, outDir },
});
