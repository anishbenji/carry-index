import { initControls } from "./controls-dom.ts";

// 96c trial case task30, never merged: a 30 ms task on every load of one page.
if (typeof location !== "undefined" && location.pathname === "/bags/aer-travel-pack-4-28l") {
  for (const end = performance.now() + 30; performance.now() < end; );
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => initControls(document), { once: true });
  } else {
    initControls(document);
  }
}
