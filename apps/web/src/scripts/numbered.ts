import type { CardNode } from "../../../../packages/deploy/src/card-tree.ts";
import { checkCard } from "../../../../packages/deploy/src/card-tree.ts";
import { CARDS_IN_HTML } from "../routes.ts";
import { buildCards } from "./card-tree.ts";
import { COMBINED } from "./combined-off.ts";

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
  if (!nav || !other || !view) return;
  other.hidden = true;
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
  const trees = new Map<HTMLElement, CardNode>();
  const entries = [...other.querySelectorAll("li")].map((item) => {
    const el = doc.createElement("li");
    el.id = item.id;
    return el;
  });
  const address = (n: number) => base + (n > 1 ? `/page/${n}` : "");
  const heading = doc.getElementById("packsH");
  const title = doc.querySelector("h1");
  const name = title?.textContent?.split(" · ")[0];
  const named = () => (view.location.hash.startsWith("#bag-") ? view.location.hash.slice(1) : "");
  /** The page link just used, for Back to return to. Any later draw of the list forgets it. */
  let turn: { from: number; link: HTMLElement | undefined } | undefined;
  const reset = () => ({ n: 1, push: false, id: "", cleared: false, status: "Loading…" });
  const pager = {
    entries,
    offset: (initial - 1) * CARDS_IN_HTML,
    address,
    wanted: { ...reset(), n: initial },
    /** How many cards make a page while the list goes to paper and comes back, which the address and Back never see. */
    paper: 0 as number,
    read(cards: readonly unknown[]) {
      if (cards.length !== entries.length) throw new Error("missing cards");
      // Only a card's own element is used here. `buildCards` checks the whole card before it makes anything from it:
      // checking every card on arrival took longer with each bag.
      (cards as readonly CardNode[]).forEach((tree, i) => {
        checkCard(tree.slice(0, 2));
        const el = entries[i];
        if (!el || el.id !== tree[1].id) throw new Error("unexpected card");
        for (const [key, value] of Object.entries(tree[1])) el.setAttribute(key, value);
        trees.set(el, tree);
      });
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
      const follow = () => {
        // Read before the draw, which forgets the turn and can rewrite the address.
        const link = turn?.from === page() && !named() ? turn.link : undefined;
        pager.wanted = { ...reset(), n: page(), id: named() };
        restore();
        // The browser scrolls back only after this event, to a position that no longer fits the cards drawn afresh. A
        // frame later, the focus brings the link into view.
        if (link) view.requestAnimationFrame(() => link.focus());
      };
      view.addEventListener("popstate", follow);
      if (
        (named() && !list.querySelector(":target")) ||
        view.location.search ||
        (COMBINED && list.dataset.types?.split(" ").some((type) => view.location.hash === `#type=${type}`))
      )
        follow();
    },
    /** Draws every match for as long as the page prints, once `whole` says that their cards are here. */
    print(count: HTMLElement, whole: () => boolean, redraw: () => void) {
      view.addEventListener("beforeprint", () => {
        if (pager.paper || !whole()) return;
        // A list still as it was served says no "Page 1" here, which drawing it adds.
        const said = [doc.title, count.textContent] as const;
        const top = view.scrollY;
        pager.paper = entries.length + CARDS_IN_HTML;
        redraw();
        const back = () => {
          pager.paper = CARDS_IN_HTML;
          redraw();
          pager.paper = 0;
          [doc.title, count.textContent] = said;
          view.scrollTo({ top, behavior: "instant" });
        };
        view.addEventListener("afterprint", back, { once: true });
      });
    },
    reset(keepTarget = false) {
      pager.wanted = {
        ...reset(),
        id: keepTarget ? named() : "",
        status: doc.activeElement?.id === "cj-sort" ? "Sorting…" : "Filtering…",
      };
    },
    draw<T extends { el: HTMLElement }>(rows: T[], rowOf: (el: HTMLElement) => T, matches: number[], query: string) {
      const { id, push, cleared } = pager.wanted;
      const index = matches.findIndex((i) => rows[i]?.el.id === id);
      const size = pager.paper || CARDS_IN_HTML;
      const pages = Math.ceil(matches.length / size) || 1;
      const n = index >= 0 ? Math.floor(index / size) + 1 : Math.min(pages, pager.wanted.n);
      const start = (n - 1) * size;
      const visible = matches.slice(start, start + size);
      const next: HTMLElement[] = [];
      for (const i of visible) {
        const row = rows[i];
        if (!row) continue;
        const tree = trees.get(row.el);
        if (tree) {
          const [made] = buildCards(doc, [tree]);
          trees.delete(row.el);
          if (made) Object.assign(row, rowOf(made));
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
      other.remove();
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
      const status = pages > 1 ? ` · Page ${n} of ${pages}` : "";
      if (pager.paper) return status;
      // An ordinary anchor such as `#map` stays. A Type has moved into the query, and a bag's fragment goes with its card.
      const hash = !push && !/^#(?:type=|bag-)/.test(view.location.hash) ? view.location.hash : "";
      const url = address(n) + query + (index >= 0 ? `#${id}` : hash);
      const { history } = view;
      turn = push && n !== page() ? { from: page(), link: links[n - 1] } : undefined;
      if (push) history.pushState(null, "", url);
      else history.replaceState(history.state, "", url);
      if (index >= 0) doc.getElementById(id)?.scrollIntoView();
      else if (push) show(heading);
      pager.wanted = { ...reset(), n };
      return status + (cleared ? ` · Filters cleared to show this ${COMBINED ? "bag" : "backpack"}.` : "");
    },
  };
  return pager;
}
