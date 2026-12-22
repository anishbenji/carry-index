/**
 * A numbered list's data: one index for the whole list, fetched when the reader turns to the filters or the page links,
 * and one file per card, fetched when a page or a result first shows that card. A page's own cost stays the same however
 * many bags the list has, and a new bag leaves every other card's file as it was.
 */
import type { LaterCards, LaterRow } from "./later-cards.ts";
import { pause, WAIT_MS } from "./later-cards.ts";
import type { ListIndex } from "./list-index.ts";
import { dress, readIndex } from "./list-index.ts";
import type { numberedPages } from "./numbered.ts";

/** With this many cards or fewer still to come, opening the filters fetches them all, so a choice shows at once. */
const FEW = 60;

export function listData(
  doc: Document,
  list: HTMLElement,
  build: string,
  pages: NonNullable<ReturnType<typeof numberedPages>>,
): LaterCards {
  const coming = new Map<HTMLElement, Promise<void>>();
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
  let stale = false;
  let ready = false;
  let on: Parameters<LaterCards["start"]>[0];

  const read = async (name: string, priority?: RequestPriority) => {
    const response = await fetch(`/assets/${name}.json`, priority && { priority });
    stale ||= response.status === 404;
    if (!response.ok) throw new Error(name);
    return response.json();
  };
  let index: Promise<void> | undefined;
  const load = (): Promise<void> => {
    index ??= read(`list-${build}`)
      .then((data: ListIndex) => {
        const here = new Map([...list.children].map((el) => [el.id, el as HTMLElement]));
        const others: HTMLElement[] = [];
        const rows: LaterRow[] = [];
        for (const bag of readIndex(data)) {
          const id = `bag-${bag.slug}`;
          let el = here.get(id);
          if (!el) {
            el = doc.createElement("li");
            el.id = id;
            el.dataset.model = bag.slug;
            pages.bags.set(el, bag);
            others.push(el);
            const own = bag.versions.length ? bag.versions : [["", bag.attributes.vol ?? ""] as const];
            // Its versions are numbered, as in its figures, until its card is here to name them.
            rows.push([bag.slug, bag.attributes.t ?? "", own.map(([t, vol], i) => [`${i + 1}`, t, vol])]);
          }
          dress(el, bag);
        }
        ready = true;
        on.index(others, rows);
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
      wait = read(`card-${pages.bags.get(el)?.card}`, priority)
        .then((tree) => pages.read(el, tree))
        .finally(() => coming.delete(el));
      coming.set(el, wait);
    }
    return wait;
  };
  const get = (els: HTMLElement[], priority?: RequestPriority) =>
    Promise.all(els.filter(pages.lacks).map((el) => card(el, priority)));
  /** Gets the index, then the cards `which` names, before the reader needs them. */
  const ahead = (which?: () => HTMLElement[]) =>
    void load()
      .then(() => (which && !connection?.saveData ? get(which(), "low") : []))
      .catch(() => {});

  return {
    pages,
    get stale() {
      return stale;
    },
    get waiting() {
      return ready ? on.wanted().filter(pages.lacks).length : 1;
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
    },
    count: () => ahead(() => (pages.bags.size > FEW ? [] : [...pages.bags.keys()])),
    need: () =>
      Promise.race([
        load()
          .then(() => get(on.wanted()))
          .then(() => true),
        pause(WAIT_MS).then(() => false),
      ]).catch(() => false),
    still: (change) => change(),
  };
}
