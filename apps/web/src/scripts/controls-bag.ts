import { initBagControls } from "./controls-dom.ts";
import { initFit } from "./fit.ts";
import { initGallery } from "./gallery.ts";
import { adoptStyle, verifiedText } from "./verified-asset.ts";
import { initViewer } from "./viewer.ts";

declare const __VIEWER_STYLE__: { url: string; integrity: string };

/**
 * Entry point for bag pages: theme and unit switching, build switches and scroll-box tab stops.
 * Bag-only features (such as a photo viewer) attach here so fabric notes and the listing never load them.
 */
const init = () => {
  initBagControls(document);
  initGallery(document);
  initFit();
  initViewer(document, async (signal) => adoptStyle(document, await verifiedText(__VIEWER_STYLE__, signal)));
};

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
}
