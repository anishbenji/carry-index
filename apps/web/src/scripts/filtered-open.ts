/**
 * Applies the filters and sort in the address of `/bags` as it opens (ADR-0056, amended). The boot snippet marks such an
 * address with `data-q`, and `listing.css` keeps everything below the title out of sight, for at most five seconds. Once
 * the directory's script is ready, its own button applies the address before anything is shown. A list that has already
 * been shown whole keeps the button, so nothing moves under the reader.
 */
export function openFiltered(doc: Document): void {
  const root = doc.documentElement;
  const view = doc.defaultView;
  const bar = doc.querySelector<HTMLElement>("[data-facets]");
  const list = doc.querySelector(".dir");
  const apply = bar?.querySelector<HTMLButtonElement>("[data-facets-apply]");
  const toggle = bar?.querySelector<HTMLButtonElement>("[data-facets-open]");
  if (!root.dataset.q || !view || !bar || !list || !apply || !toggle) return;

  const show = (): void => {
    // The directory offers the button only when the address holds a valid choice.
    if (view.getComputedStyle(list).visibility === "hidden" && !apply.classList.contains("off")) {
      const [visit] = view.performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
      // On Back and on a reload the browser has already put the reader at their place in the filtered list.
      const named = visit?.type === "navigate" && doc.querySelector(":target");
      const top = named ? named.getBoundingClientRect().top : 0;
      apply.click();
      // The button opens the panel for the reader who pressed it. A hidden button takes no focus.
      toggle.click();
      if (named) {
        // The section the address names stays in place. With no bag left it is gone, and the count says so.
        if (named.getClientRects().length) view.scrollBy(0, named.getBoundingClientRect().top - top);
        else view.scrollTo(0, 0);
      }
    }
    delete root.dataset.q;
  };

  if (bar.dataset.ready !== undefined) show();
  // Runs in the directory script's own task, before the browser paints.
  else
    new MutationObserver((_, observer) => {
      observer.disconnect();
      show();
    }).observe(bar, { attributeFilter: ["data-ready"] });
}
