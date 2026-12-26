// The site as `vite build` makes it, with exactly CARDS_IN_HTML backpacks in UHMWPE however many are published.
import { build } from "vite";
import { staticSite } from "../build/static-site.ts";
import { CARDS_IN_HTML } from "../src/routes.ts";
import config, { siteOptions } from "../vite.config.ts";

const [outDir = ""] = process.argv.slice(2);
if (!outDir) throw new Error("usage: one-page-build.ts <out folder>");
process.env.UHMWPE_TOTAL = String(CARDS_IN_HTML);
const plugins = [config.plugins].flat(3);
const at = plugins.findIndex((plugin) => plugin && "name" in plugin && plugin.name === "cj-static-site");
if (at < 0) throw new Error("the site's own build has no cj-static-site plugin");
plugins[at] = staticSite({ ...siteOptions, exporter: `${siteOptions.root}test/uhmwpe-export.ts` });
await build({
  ...config,
  root: siteOptions.root,
  configFile: false,
  logLevel: "error",
  plugins,
  build: { ...config.build, outDir },
});
