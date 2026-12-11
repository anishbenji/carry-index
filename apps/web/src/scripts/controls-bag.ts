import { initBagControls } from "./controls-dom.ts";

/**
 * Entry point for bag pages: theme and unit switching, build switches and scroll-box tab stops.
 * Bag-only features (such as a photo viewer) attach here so fabric notes and the listing never load them.
 */
if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => initBagControls(document), { once: true });
  } else {
    initBagControls(document);
  }
}
