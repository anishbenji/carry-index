import { initBootedBagControls } from "./controls-dom.ts";

/** Entry point for the home page: theme and unit switching without bag-page gallery, viewer or airline-fit code. */
if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => initBootedBagControls(document), { once: true });
  } else {
    initBootedBagControls(document);
  }
}
