/**
 * The bags on a numbered list's other pages: what the filters read, then each card's tree, kept until the card is
 * first shown.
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
  readonly stale: boolean;
  /** How many bags are still without their card. */
  readonly waiting: number;
  /** Starts the background download; with data saver on, only offers the cards. */
  start(on: {
    /** The bags still to come, once the filters can count them. */
    index: (entries: HTMLElement[], rows: readonly LaterRow[]) => void;
    /** The reader pressed the load button. */
    press: () => void;
  }): void;
  /** Whether every card is here, once they are or it is clear that they are not coming soon. `afresh` gives up on a
   * download still under way, which may have stalled for good. */
  need(afresh?: boolean): Promise<boolean>;
}

/** How long a reader waits for the data before the page says so. The download itself carries on. */
export const WAIT_MS = 10_000;
/** A drawing that stalls must not hold the data back for longer than this, as it does not hold the drawings. */
const DRAWINGS_MS = 5_000;

/** How each card's text begins in the data file; the build checks it. A quote inside a string is escaped, so no text in
 * a card can match. */
export const CARD = '["li",{"class":"card","id":"';
/** Parsing the whole file at once blocks the page for longer with each bag, so the browser gets a turn after this many. */
const CARDS_AT_ONCE = 20;

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The cards in a data file's text. */
async function readCards(texts: readonly string[]): Promise<unknown[]> {
  const cards: unknown[] = [];
  for (const [i, text] of texts.entries()) {
    if (i && i % CARDS_AT_ONCE === 0) await pause(0);
    // What is cut off is the comma before the next card, or the file's own `]}` after the last.
    cards.push(JSON.parse(CARD + text.slice(0, i < texts.length - 1 ? -1 : -2)));
  }
  return cards;
}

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
  const view = doc.defaultView;
  const build = list?.dataset.later;
  if (!list || !view || !build) return undefined;
  const pages = numberedPages(doc, list);
  if (!pages) return undefined;
  const { entries } = pages;
  let stale = false;
  const root = doc.documentElement;
  let on: Parameters<LaterCards["start"]>[0] | undefined;
  let waiting = entries.length;

  let cache: RequestCache = "default";
  const read = async (kind: "index" | "data", signal: AbortSignal): Promise<string> => {
    const response = await fetch(`/assets/later-${kind}-${build}.json`, { priority: "low", signal, cache });
    const text = response.ok ? await response.text() : "";
    // An answer already on its way when its attempt was given up still arrives.
    signal.throwIfAborted();
    if (!text.startsWith(`{"build":"${build}",`)) {
      stale = response.ok || response.status === 404 || response.status === 410;
      throw new Error(`no later ${kind}`);
    }
    return text;
  };

  /** Runs `change` with the section the reader is looking at held still, also while the browser settles card heights. */
  const still = (change: () => void): void => {
    const top = (el: Element) => el.getBoundingClientRect().top;
    const below = [...doc.querySelectorAll<HTMLElement>("#packs ~ section")];
    const near =
      // The first whose heading is on screen.
      below.find(
        (el) => (el.querySelector("h2") ?? el).getBoundingClientRect().bottom > 0 && top(el) < view.innerHeight,
      ) ?? below.findLast((el) => top(el) < 0);
    const spot = (): number | undefined => near && top(near);
    const before = spot();
    change();
    const off = (): number => (before === undefined ? 0 : (spot() ?? before) - before);
    let frames = 12;
    let y = view.scrollY;
    const keep = (): void => {
      // The reader has scrolled: the page is theirs again.
      if (Math.abs(view.scrollY - y) > 1 && Math.abs(off()) > 1 && frames < 12) return;
      const by = off();
      if (Math.abs(by) >= 1) view.scrollBy({ top: by, behavior: "instant" });
      y = view.scrollY;
      if (--frames) view.requestAnimationFrame(keep);
    };
    keep();
  };

  const { bar: controls, button } = controlButton(doc, `Load ${waiting} more card${waiting === 1 ? "" : "s"}`);
  button.dataset.laterLoad = "";
  // A hidden `.controls` keeps its room, so what is hidden is the paragraph around it.
  const offer = doc.createElement("p");
  offer.hidden = true;
  offer.append(controls);

  const fill = (cards: readonly unknown[]): void => {
    pages.read(cards);
    if (doc.activeElement === button) doc.querySelector<HTMLElement>("[data-facets-open]")?.focus();
    waiting = 0;
    offer.hidden = true;
  };

  const offerLoad = (): void => {
    if (!offer.hidden) return;
    still(() => {
      offer.hidden = false;
    });
  };

  let indexed = false;
  let attempt: AbortController | undefined;
  let all: Promise<void> | undefined;
  const load = (): Promise<void> => {
    all ??= (async () => {
      attempt = new AbortController();
      const { signal } = attempt;
      try {
        if (!indexed) {
          const { rows } = JSON.parse(await read("index", signal)) as { rows: readonly LaterRow[] };
          if (rows.length !== entries.length || rows.some(([slug], i) => entries[i]?.id !== `bag-${slug}`))
            throw new Error("unexpected backpack index");
          on?.index(entries, rows);
          indexed = true;
        }
        const cards = await readCards((await read("data", signal)).split(CARD).slice(1));
        signal.throwIfAborted();
        fill(cards);
      } catch (error) {
        // An attempt given up has nothing to say about the one that took its place.
        if (!signal.aborted) {
          all = undefined;
          offerLoad();
        }
        throw error;
      }
    })();
    return all;
  };

  return {
    pages,
    get stale() {
      return stale;
    },
    get waiting() {
      return waiting;
    },
    start(handlers) {
      on = handlers;
      list.after(offer);
      button.addEventListener("click", handlers.press);
      void (async () => {
        // The controls first bring a returning reader back to their place, before any card changes.
        for (let frames = 60; frames > 0 && root.dataset.js?.includes("#place;"); frames--)
          await new Promise((resolve) => view.requestAnimationFrame(resolve));
        const { connection } = view.navigator as Navigator & { connection?: { saveData?: boolean } };
        if (connection?.saveData) {
          offerLoad();
          return;
        }
        // The bag the address names is on another page, so its card cannot wait for this page's drawings.
        if (!entries.some(({ id }) => id === view.location.hash.slice(1))) {
          const drawings = [...list.querySelectorAll<HTMLImageElement>(".card:first-child img")];
          await Promise.race([pause(DRAWINGS_MS), Promise.all(drawings.map((img) => img.decode().catch(() => {})))]);
        }
        await load().catch(() => {});
      })();
    },
    async need(afresh) {
      if (afresh && waiting) {
        attempt?.abort();
        all = undefined;
        // Chromium can keep a request waiting for the cache entry of the same file's stalled download, cancelled or not.
        cache = "reload";
      }
      // Said on the button too: the status line is some screens above it.
      button.textContent = "Loading…";
      const came = await Promise.race([
        load().then(
          () => true,
          () => false,
        ),
        pause(WAIT_MS).then(() => false),
      ]);
      if (!came) offer.hidden = true;
      return came;
    },
  };
}
