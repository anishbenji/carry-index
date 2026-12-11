import { initThemeControls } from "./controls-dom.ts";

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => initThemeControls(document), { once: true });
  } else {
    initThemeControls(document);
  }
}
