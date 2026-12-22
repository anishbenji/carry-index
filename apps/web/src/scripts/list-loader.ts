/**
 * A numbered list's data: one index for the whole list, and one file per card, fetched when a page or a result first
 * shows that card. A page's own cost stays the same however many bags the list has, and a new bag leaves every other
 * card's file as it was. An index small enough to go unnoticed (`data-near`, set by the build) comes in the background;
 * a larger one when the reader turns to the filters or the page links.
 */
import type { LaterCards } from "./later-cards.ts";
import { pause, WAIT_MS } from "./later-cards.ts";
import type { numberedPages } from "./numbered.ts";

/** A result shows once this many of its cards are here. The rest, below the screen, follow into the room kept for them. */
const FIRST = 4;
/** With this many cards or fewer still to come, opening the filters fetches them all, so a choice shows at once. */
const FEW = 60;

export function listLoader(
  doc: Document,
  list: HTMLElement,
  build: string,
  pages: NonNullable<ReturnType<typeof numberedPages>>,
): LaterCards {
  const coming = new Map<HTMLElement, Promise<void>>();
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
  const saving = connection?.saveData;
  let stale = false;
  let on: Parameters<LaterCards["start"]>[0];
  const read = async (name: string, priority?: RequestPriority) => {
    const response = await fetch(`/assets/${name}.json`, priority && { priority });
    stale ||= response.status === 404;
    if (!response.ok) throw new Error(name);
    return response.json();
  };
  let index: Promise<void> | undefined;
  const load = (priority?: RequestPriority): Promise<void> => {
    index ??= Promise.all([read(`list-${build}`, priority), import("./list-data.ts")])
      .then(([data, { openList }]) => {
        pages.data = openList(doc, list, data);
        const { entries, rows } = pages.data;
        on.index(entries, rows, data.a);
      })
      .catch((error) => {
        index = undefined;
        throw error;
      });
    return index;
  };
  const card = (el: HTMLElement, priority?: RequestPriority): Promise<void> => {
    let wait = coming.get(el);
    if (!wait) {
      wait = read(pages.data?.file(el) ?? "", priority)
        .then((tree) => pages.data?.read(el, tree))
        .finally(() => coming.delete(el));
      coming.set(el, wait);
    }
    return wait;
  };
  const lacking = (els: HTMLElement[]) => els.filter((el) => pages.data?.lacks(el));
  const get = (els: HTMLElement[], priority?: RequestPriority) =>
    Promise.all(lacking(els).map((el) => card(el, priority)));
  /** Gets the index, then the cards `which` names, before the reader needs them. */
  const ahead = (which?: () => HTMLElement[]) =>
    void load()
      .then(() => (which && !saving ? get(which(), "low") : []))
      .catch(() => {});

  return {
    pages,
    get stale() {
      return stale;
    },
    get waiting() {
      return pages.data ? lacking(on.wanted().slice(0, FIRST)).length : 1;
    },
    start(handlers) {
      on = handlers;
      for (const type of ["pointerover", "focusin", "touchstart"] as const)
        list.parentElement?.addEventListener(
          type,
          ({ target }) => {
            const n = pages.of(target);
            if (n) ahead(() => on.wanted(n));
            else if ((target as Element).closest("[data-facets]")) ahead();
          },
          { passive: true },
        );
      if ("near" in list.dataset && !saving)
        // As before: after the first card's drawings, or five seconds.
        void Promise.race([
          pause(5000),
          Promise.all([...list.querySelectorAll<HTMLImageElement>(".card:first-child img")].map((img) => img.decode())),
        ])
          .catch(() => {})
          .then(() => load("low"))
          .catch(() => {});
    },
    count: () =>
      ahead(() => {
        const left = pages.data?.left() ?? [];
        return left.length > FEW ? [] : left;
      }),
    need: () =>
      Promise.race([
        load()
          .then(() => get(on.wanted().slice(0, FIRST)))
          .then(() => true),
        pause(WAIT_MS).then(() => false),
      ]).catch(() => false),
    still: (change) => change(),
    peek: (which) => ahead(() => which().slice(0, FIRST)),
    rest: () => (lacking(on.wanted()).length ? get(on.wanted()).then(() => {}) : undefined),
  };
}
