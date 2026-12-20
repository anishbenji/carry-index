import { initBootedBagControls } from "./controls-dom.ts";
import { initFit } from "./fit.ts";
import { initGallery } from "./gallery.ts";
import type { VerifiedAsset } from "./verified-asset.ts";
import { adoptStyle, verifiedText } from "./verified-asset.ts";
import { initViewer } from "./viewer.ts";

declare const __VIEWER_ASSET__: VerifiedAsset;

/**
 * Entry point for bag pages: theme and unit switching, build switches and scroll-box tab stops.
 * Bag-only features (such as a photo viewer and airline fit) attach here so fabric notes, home, `/bags` and listings never load them.
 */
const init = () => {
  let onFitChange: (() => void) | undefined;
  const notify = () => onFitChange?.();
  initBootedBagControls(document, notify);
  initGallery(document, notify);
  onFitChange = initFit();
  initViewer(document, async (signal) => adoptStyle(document, await verifiedText(__VIEWER_ASSET__, signal)));
};

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
}
