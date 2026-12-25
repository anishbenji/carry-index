import { initBootedBagControls } from "./controls-dom.ts";
import { openFiltered } from "./filtered-open.ts";

/**
 * Entry point for the home page and `/bags` directory: theme and unit switching without bag-page gallery, viewer or
 * airline-fit code. Also unwraps the directory's bare `<template>` holding its deferred filter script
 * and opens a filtered address (`filtered-open.ts`).
 */
const init = () => {
  initBootedBagControls(document);
  openFiltered(document);
  for (const late of document.querySelectorAll("template")) if (!late.attributes.length) late.after(late.content);
};

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
}
