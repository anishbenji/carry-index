import { initBagControls } from "./controls-dom.ts";
import { initGallery } from "./gallery.ts";
import { initViewer } from "./viewer.ts";

/**
 * Entry point for bag pages: theme and unit switching, build switches and scroll-box tab stops.
 * Bag-only features (such as a photo viewer) attach here so fabric notes and the listing never load them.
 */
const init = () => {
  initBagControls(document);
  initGallery(document);
  initViewer(document);
};

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
}
