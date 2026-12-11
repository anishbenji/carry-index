import { initListingControls } from "./controls-dom.ts";

/**
 * Entry point for listing pages: bag-page controls plus return-to-your-bag state and the lazy listing island.
 */
if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => initListingControls(document), { once: true });
  } else {
    initListingControls(document);
  }
}
