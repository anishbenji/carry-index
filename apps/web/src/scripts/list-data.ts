/**
 * What a numbered list needs once the reader turns to its filters or page links, in a file of its own so that a reader
 * who only looks at the page never pays for it: the index read into the rows the filters work on, and the cards built
 * from their files.
 */
import { CARDS_IN_HTML } from "../routes.ts";
import { buildCards } from "./card-tree.ts";
import type { LaterRow } from "./later-cards.ts";
import type { IndexedBag, ListIndex } from "./list-index.ts";
import { dress, readIndex } from "./list-index.ts";

export function openList(doc: Document, list: HTMLElement, index: ListIndex) {
  const here = new Map([...list.children].map((el) => [el.id, el as HTMLElement]));
  /** The bags without their card, and the cards fetched but never shown. */
  const bags = new Map<HTMLElement, IndexedBag>();
  const made = new Map<HTMLElement, HTMLElement>();
  const entries: HTMLElement[] = [];
  const rows: LaterRow[] = [];
  /** Every bag in the list's own order, and its place there. */
  const order: HTMLElement[] = [];
  const places = new Map<HTMLElement, number>();
  for (const bag of readIndex(index)) {
    const id = `bag-${bag.slug}`;
    let el = here.get(id);
    if (!el) {
      el = doc.createElement("li");
      el.id = id;
      el.dataset.model = bag.slug;
      bags.set(el, bag);
      entries.push(el);
      const own = bag.versions.length ? bag.versions : [["", bag.attributes.vol ?? ""] as const];
      // Its versions are numbered, as in its figures, until its card is here to name them.
      rows.push([bag.slug, bag.attributes.t ?? "", own.map(([t, vol], i) => [`${i + 1}`, t, vol])]);
    }
    dress(el, bag);
    places.set(el, order.push(el) - 1);
  }
  // Made in a document of its own, so no drawing is requested before its card is in the page.
  const apart = doc.implementation.createHTMLDocument();
  return {
    entries,
    rows,
    left: () => [...bags.keys()].filter((el) => !made.has(el)),
    /** Whether the bag's card is still to be fetched. */
    lacks: (el: HTMLElement) => bags.has(el) && !made.has(el),
    file: (el: HTMLElement) => `card-${bags.get(el)?.card}`,
    /** The file with all the cards of the bag's page in the unfiltered list, and those bags in its order. */
    page(el: HTMLElement): [file: string, bags: HTMLElement[]] {
      const page = Math.floor((places.get(el) ?? 0) / CARDS_IN_HTML);
      return [`cards-${index.P[page]}`, order.slice(page * CARDS_IN_HTML, (page + 1) * CARDS_IN_HTML)];
    },
    read(el: HTMLElement, tree: unknown) {
      const [card] = buildCards(apart, [tree]);
      const bag = bags.get(el);
      if (!bag || card?.id !== el.id) throw new Error(el.id);
      dress(card, bag);
      made.set(el, card);
    },
    /** The bag's card, once: from then on it stands for the bag. */
    take(el: HTMLElement) {
      const card = made.get(el);
      if (card) {
        made.delete(el);
        bags.delete(el);
      }
      return card;
    },
  };
}
