import { initControls } from "./controls-dom.ts";

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => initControls(document), { once: true });
  } else {
    initControls(document);
  }
}
