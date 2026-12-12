import { initListingControls } from "./controls-dom.ts";

// The boot script imports the controls only after parsing and paint. A clipped view may otherwise wait for a swipe.
const cards = document.querySelectorAll("[data-facet-list] > .card");
const first = cards[0];
if (first && window.IntersectionObserver) {
  const root = document.documentElement.dataset;
  const images = [...first.querySelectorAll("img")];
  const nearby = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) release();
    },
    { rootMargin: "160px" },
  );
  // Decoding can finish while the next document is in flight. Don't start another card on the departing page.
  const leave = () => {
    root.hold = "leaving";
  };
  addEventListener("beforeunload", leave);
  function release() {
    removeEventListener("beforeunload", leave);
    if (root.hold !== "leaving") delete root.hold;
    nearby.disconnect();
    for (const image of images) image.loading = "lazy";
  }
  root.hold = "1";
  for (const card of cards) if (card !== first) nearby.observe(card);
  setTimeout(() => {
    // A cancelled navigation or a cached page must not keep the hold.
    delete root.hold;
    release();
  }, 5000);
  void Promise.allSettled(
    images.map((image) => {
      if (!image.complete) {
        image.fetchPriority = "high";
        image.loading = "eager";
      }
      return image.decode().catch(release);
    }),
  ).then(release);
}
initListingControls(document);
