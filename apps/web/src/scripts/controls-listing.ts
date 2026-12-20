import { initBootedListingControls } from "./controls-dom.ts";

// The boot script imports the controls only after parsing and paint. A clipped view may otherwise wait for a swipe.
const [first, ...later] = document.querySelectorAll("[data-facet-list] > .card");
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
  let leaving = false;
  const leave = () => {
    leaving = true;
  };
  addEventListener("beforeunload", leave);
  function release() {
    removeEventListener("beforeunload", leave);
    if (!leaving) delete root.hold;
    nearby.disconnect();
    for (const image of images) image.loading = "lazy";
  }
  root.hold = "1";
  for (const card of later) nearby.observe(card);
  // A cancelled navigation, or a page the Back button brings back from memory, must not keep the hold.
  const show = () => {
    leaving = false;
    release();
  };
  setTimeout(show, 5000);
  addEventListener("pageshow", (event) => event.persisted && show());
  void Promise.all(
    images.map((image) => {
      image.fetchPriority = "high";
      image.loading = "eager";
      return image.decode().catch(release);
    }),
  ).then(release);
}
initBootedListingControls(document);
