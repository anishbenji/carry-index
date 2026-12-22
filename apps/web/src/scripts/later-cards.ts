/**
 * A numbered list's data: one index for the whole list, and its cards in files, one per card and one per page of cards,
 * fetched when a page or a result first shows them. A page's own cost stays the same however many bags the list has, and a new bag leaves every other
 * card's file as it was. An index small enough to go unnoticed (`data-near`, set by the build) comes in the background;
 * a larger one when the reader turns to the filters or the page links.
 */
import { numberedPages } from "./numbered.ts";

/** A bag as the filters read it before its card is built: slug, its tokens, and per version slug, tokens, volume. */
export type LaterRow = readonly [
  slug: string,
  tokens: string,
  versions: readonly (readonly [string, string, string])[],
];

export interface LaterCards {
  pages: NonNullable<ReturnType<typeof numberedPages>>;
  /** The page names files of a build the site no longer has. */
  readonly stale: boolean;
  /** How many of the first cards of what the controls ask for are still to come. */
  readonly waiting: number;
  /** How many of what the controls ask for are missing, or, without the index, how many bags the other pages have. */
  readonly missing: number;
  /** Listens for the reader turning to the filters or the page links, and gets a small index in the background. */
  start(on: {
    /** The bags on other pages, once the filters can count them. */
    index: (entries: HTMLElement[], rows: readonly LaterRow[], makers: string[]) => void;
    /** The bags page `n`, or the page asked for, shows of the choices now in the controls. */
    wanted: (n?: number) => HTMLElement[];
  }): void;
  /** Gets what the filters read, unless it is here or on its way. */
  count(): void;
  /** Whether the first cards are here, once they are or it is clear that they are not coming soon. */
  need(): Promise<boolean>;
  /** Gets the cards the list now only keeps room for, if any. */
  rest(): Promise<void> | undefined;
  /** Fetches the first cards of a choice about to be made. */
  peek(which: () => HTMLElement[]): void;
}

/** How long a reader waits for the data before the page says so. The download itself carries on. */
export const WAIT_MS = 10_000;
/** A result shows once this many of its cards are here. The rest, below the screen, follow into the room kept for them. */
const FIRST = 4;
/** With this many cards or fewer still to come, opening the filters fetches them all, so a choice shows at once. */
const FEW = 60;

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Creates `<span class="controls"><button type="button">text</button></span>` for deferred card actions. */
export function controlButton(doc: Document, text: string): { bar: HTMLSpanElement; button: HTMLButtonElement } {
  const button = doc.createElement("button");
  button.type = "button";
  button.textContent = text;
  const bar = doc.createElement("span");
  bar.className = "controls";
  bar.append(button);
  return { bar, button };
}

export function laterCards(doc: Document): LaterCards | undefined {
  const list = doc.querySelector<HTMLElement>("[data-later]");
  const build = list?.dataset.later;
  if (!list || !build) return undefined;
  const pages = numberedPages(doc, list);
  if (!pages) return undefined;
  const coming = new Map<HTMLElement, Promise<void>>();
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
  const saving = connection?.saveData;
  const elsewhere = Number.parseInt(doc.querySelector("[data-count]")?.textContent ?? "", 10) - list.children.length;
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
  const get = (els: HTMLElement[], priority?: RequestPriority) => {
    const { data } = pages;
    const files = new Map<string, HTMLElement[]>();
    for (const el of data ? lacking(els) : []) {
      const [file, bags] = data?.page(el) ?? ["", []];
      if (!files.has(file)) files.set(file, bags);
    }
    // Most of a page's cards come in its one file, a few one by one.
    for (const [file, bags] of files) {
      const left = lacking(bags).filter((el) => !coming.has(el));
      if (left.filter((el) => els.includes(el)).length * 2 <= left.length || left.length < 2) continue;
      const wait = read(file, priority)
        .then((trees: unknown[]) => {
          for (const el of lacking(left)) data?.read(el, trees[bags.indexOf(el)]);
        })
        .finally(() => {
          for (const el of left) coming.delete(el);
        });
      for (const el of left) coming.set(el, wait);
    }
    return Promise.all(lacking(els).map((el) => card(el, priority)));
  };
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
    get missing() {
      return pages.data ? lacking(on.wanted()).length : elsewhere;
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
      // A reader near the end of this page is likely to want the next one, so its cards come before the tap.
      if (!saving)
        new IntersectionObserver(
          (entries) => {
            // From above only: one who has gone past, to the chart say, gets that first.
            if (entries.some((entry) => entry.isIntersecting && entry.boundingClientRect.top > 0))
              ahead(() => on.wanted(pages.wanted.n + 1));
          },
          { rootMargin: "1200px" },
        ).observe(pages.nav);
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
    peek: (which) => ahead(() => which().slice(0, FIRST)),
    rest: () => (lacking(on.wanted()).length ? get(on.wanted()).then(() => {}) : undefined),
  };
}
