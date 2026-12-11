import type { ListingIsland } from "./controls-dom.ts";

/**
 * The global the listing's boot snippet sets to a function that imports the listing island. The snippet names the
 * island, rather than the controls script, so that no other page's scripts name it or carry Vite's preload helper.
 */
export const LISTING_LOADER = "cjList";

export type ListingWindow = { [LISTING_LOADER]?: () => Promise<ListingIsland> };
