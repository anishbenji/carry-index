import { CARDS_IN_HTML } from "../routes.ts";
import { COMBINED } from "./combined-off.ts";
import type { openList } from "./list-data.ts";

const plain = (event: MouseEvent) =>
  !(event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || event.button);

const show = (heading: HTMLElement | null) => {
  if (!heading) return;
  heading.tabIndex = -1;
  heading.focus();
  heading.scrollIntoView();
};

export function numberedPages(doc: Document, list: HTMLElement) {
  const nav = doc.querySelector<HTMLElement>("[data-pages]");
  const other = doc.querySelector<HTMLElement>("[data-other]");
  const view = doc.defaultView;
  if (!nav || !view) return;
  if (other) other.hidden = true;
  // WebKit can lose a `#map` address's place when the page above it changes height during loading, on the first page as on
  // later ones. A new visit there is put back at the section unless the reader has moved on, and so is the reload below,
  // which leaves the mark.
  const { w: wheel, t: touch } = doc.documentElement.dataset;
  const marked = view.history.state === "chart";
  const [visit] = view.performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  if (marked) {
    view.history.replaceState(null, "");
    show(doc.getElementById("mapH"));
  }
  if (marked || (visit?.type === "navigate" && view.location.hash === "#map" && !wheel && !touch))
    doc.getElementById("map")?.scrollIntoView();
  const links = [...nav.querySelectorAll<HTMLAnchorElement>("a:not(#table)")];
  const base = links[0]?.pathname ?? "";
  const page = () => Number(view.location.pathname.split("/page/")[1] || 1);
  const initial = page();
  // Paging in place can bring a page without the chart to the address its link names, so only a reload draws the chart.
  const chart = doc.querySelector<HTMLAnchorElement>("[data-chart]");
  chart?.addEventListener("click", (event) => {
    if (!plain(event) || chart.pathname !== view.location.pathname) return;
    event.preventDefault();
    view.history.pushState("chart", "", chart.href);
    view.location.reload();
  });
  const address = (n: number) => base + (n > 1 ? `/page/${n}` : "");
  const heading = doc.getElementById("packsH");
  const title = doc.querySelector("h1");
  const name = title?.textContent?.split(" · ")[0];
  const named = () => (view.location.hash.startsWith("#bag-") ? view.location.hash.slice(1) : "");
  const reset = () => ({ n: 1, push: false, id: "", cleared: false, status: "Loading…" });
  // Where a reader was on the page they go back to (`keepPlace` in `controls-dom.ts`), while its cards are still to come:
  // the browser puts them there at once, on the list that is about to change.
  let place: string[] | undefined;
  let draws = 0;
  for (const type of ["wheel", "touchstart", "keydown"])
    view.addEventListener(
      type,
      () => {
        place = undefined;
      },
      { passive: true },
    );
  const pager = {
    nav,
    /** The list's data, once the reader has asked for it. */
    data: undefined as ReturnType<typeof openList> | undefined,
    /** The page a page link leads to. */
    of: (target: EventTarget | null) => links.indexOf((target as Element).closest("a") as HTMLAnchorElement) + 1,
    offset: (initial - 1) * CARDS_IN_HTML,
    address,
    wanted: { ...reset(), n: initial },
    /** Which of the matches the next drawing shows. */
    slice<T extends { el: HTMLElement }>(
      rows: T[],
      matches: number[],
      page?: number,
    ): { index: number; pages: number; n: number; visible: number[] } {
      const index = matches.findIndex((i) => rows[i]?.el.id === pager.wanted.id);
      const pages = Math.ceil(matches.length / CARDS_IN_HTML) || 1;
      const n = index >= 0 ? Math.floor(index / CARDS_IN_HTML) + 1 : Math.min(pages, page ?? pager.wanted.n);
      const start = (n - 1) * CARDS_IN_HTML;
      return { index, pages, n, visible: matches.slice(start, start + CARDS_IN_HTML) };
    },
    start(change: () => void, restore: () => void) {
      links.forEach((link, i) => {
        link.addEventListener("click", (event) => {
          if (!plain(event)) return;
          event.preventDefault();
          pager.wanted = { ...reset(), n: i + 1, push: true };
          change();
        });
      });
      const follow = (event?: PopStateEvent) => {
        pager.wanted = { ...reset(), n: page(), id: named() };
        const before = draws;
        restore();
        place =
          draws === before && String(event?.state).startsWith("#place;") ? event?.state.split(";").slice(1) : undefined;
      };
      view.addEventListener("popstate", follow);
      if (
        (named() && !list.querySelector(":target")) ||
        view.location.search ||
        (COMBINED && list.dataset.types?.split(" ").some((type) => view.location.hash === `#type=${type}`))
      )
        follow();
    },
    reset(keepTarget = false) {
      pager.wanted = {
        ...reset(),
        id: keepTarget ? named() : "",
        status: doc.activeElement?.id === "cj-sort" ? "Sorting…" : "Filtering…",
      };
    },
    draw<T extends { el: HTMLElement }>(
      rows: T[],
      rowOf: (el: HTMLElement) => T,
      matches: number[],
      query: string,
      filling: boolean,
    ) {
      const { id, push, cleared } = pager.wanted;
      draws++;
      const { index, pages, n, visible } = pager.slice(rows, matches);
      const next: HTMLElement[] = [];
      for (const i of visible) {
        const row = rows[i];
        if (!row) continue;
        const card = pager.data?.take(row.el);
        if (card) Object.assign(row, rowOf(card));
        else if (pager.data?.lacks(row.el)) {
          // It takes the room `listing.css` keeps for a card not drawn yet.
          row.el.className = "card";
          row.el.style.contain = "size";
        }
        next.push(row.el);
      }
      // Preserve cards that stay visible, including the reader's chosen version and focus.
      const keep = new Set(next);
      for (const child of [...list.children]) if (!keep.has(child as HTMLElement)) child.remove();
      next.forEach((card, i) => {
        const at = list.children.item(i);
        if (at !== card) list.insertBefore(card, at);
      });
      other?.remove();
      // The controls apply the active units to any newly shown or restored cards and re-measure scroll boxes.
      doc.dispatchEvent(new view.Event("contentvisibilityautostatechange"));
      links.forEach((link, i) => {
        link.hidden = i >= pages || pages === 1;
        link.href = address(i + 1) + query;
        if (i + 1 === n) link.setAttribute("aria-current", "page");
        else link.removeAttribute("aria-current");
      });
      const suffix = pages > 1 ? ` · Page ${n}` : "";
      if (title) title.textContent = name + suffix;
      doc.title = doc.title.replace(/ · Page \d+/, "").replace(" · ", `${suffix} · `);
      // An ordinary anchor such as `#map` stays. A Type has moved into the query, and a bag's fragment goes with its card.
      const hash =
        filling || (COMBINED && !push && !/^#(?:type=|bag-)/.test(view.location.hash)) ? view.location.hash : "";
      const url = address(n) + query + (index >= 0 ? `#${id}` : hash);
      const { history } = view;
      if (push) history.pushState(null, "", url);
      else history.replaceState(history.state, "", url);
      if (index >= 0) doc.getElementById(id)?.scrollIntoView();
      else if (push) show(heading);
      else if (place) {
        const [at = "", top] = place;
        const by = (doc.getElementById(at)?.getBoundingClientRect().top ?? Number(top)) - Number(top);
        view.scrollBy({ top: by, behavior: "instant" });
        if (!visible.some((i) => pager.data?.lacks(rows[i]?.el as HTMLElement))) place = undefined;
      }
      pager.wanted = { ...reset(), n };
      return (
        (pages > 1 ? ` · Page ${n} of ${pages}` : "") +
        (cleared ? ` · Filters cleared to show this ${COMBINED ? "bag" : "backpack"}.` : "")
      );
    },
  };
  return pager;
}
