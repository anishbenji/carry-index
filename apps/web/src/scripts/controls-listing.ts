import { initListingControls } from "./controls-dom.ts";

// Keep the existing CSS gate across the controls reveal so later cards cannot compete with the first download.
function holdLaterDrawings() {
  const list = document.querySelector("[data-facet-list]");
  const first = list?.firstElementChild;
  if (!list || !first || first.hasAttribute("hidden") || !window.IntersectionObserver) return;
  const images = [...first.querySelectorAll<HTMLImageElement>(".draw img")];
  if (images.every((img) => img.complete) || images.some((img) => img.complete && !img.naturalWidth)) return;

  const root = document.documentElement.dataset;
  const nearby = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) release();
    },
    { rootMargin: "160px" },
  );
  const order = new MutationObserver(() => {
    if (first !== list.firstElementChild || first.hasAttribute("hidden")) release();
  });
  const events = new AbortController();
  const options = { signal: events.signal };
  function release() {
    delete root.hold;
    for (const image of images) image.loading = "lazy";
    nearby.disconnect();
    order.disconnect();
    events.abort();
  }
  root.hold = "1";
  for (const card of list.children) if (card !== first) nearby.observe(card);
  order.observe(list, { childList: true });
  order.observe(first, { attributeFilter: ["hidden"] });
  list.addEventListener(
    "animationend",
    (event) => {
      if (event.target === list) release();
    },
    options,
  );
  for (const img of images) {
    // The controls start after paint. A browser may otherwise defer the sideways-clipped views until a swipe.
    if (!img.complete) img.loading = "eager";
    img.addEventListener("error", release, options);
    img.addEventListener(
      "load",
      () => {
        if (images.every((image) => image.complete)) release();
      },
      options,
    );
  }
}

function start() {
  holdLaterDrawings();
  initListingControls(document);
}

/**
 * Entry point for listing pages: bag-page controls plus return-to-your-bag state and the lazy listing island.
 */
if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
}
