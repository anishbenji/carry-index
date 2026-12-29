import type { StaticSiteOptions } from "../build/static-site.ts";
import { staticSite } from "../build/static-site.ts";
import config from "../vite.config.ts";

/** The plugins of the site's own build, with its pages made from `options`. */
export function sitePlugins(options: StaticSiteOptions) {
  const plugins = [config.plugins].flat(3);
  const at = plugins.findIndex((plugin) => plugin && "name" in plugin && plugin.name === "cj-static-site");
  if (at < 0) throw new Error("the site's own build has no cj-static-site plugin");
  plugins[at] = staticSite(options);
  return plugins;
}
