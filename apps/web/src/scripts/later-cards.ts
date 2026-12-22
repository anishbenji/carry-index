/**
 * On a single page the missing cards replace their short entries in place. Numbered lists keep the trees
 * until a card is first shown. Both share the same in-flight index and data requests. A combined list with later cards
 * always has numbered pages, so its script is built without the single page's parts (`COMBINED`).
 */
import { buildCards } from "./card-tree.ts";
import { COMBINED } from "./combined-off.ts";
import { numberedPages } from "./numbered.ts";

/** A bag as the filters read it before its card is built: slug, its tokens, and per version slug, tokens, volume. */
export type LaterRow = readonly [
  slug: string,
  tokens: string,
  versions: readonly (readonly [string, string, string])[],
];

export interface LaterCards {
  pages: ReturnType<typeof numberedPages>;
  readonly stale: boolean;
  /** How many bags are still without their card. */
  readonly waiting: number;
  /** Starts the background download; with data saver on, only offers the cards. */
  start(on: {
    /** The bags still to come, once the filters can count them. */
    index: (entries: HTMLElement[], rows: readonly LaterRow[]) => void;
    /** Every card is available. */
    joined: () => void;
    /** The reader pressed the load button. */
    press: () => void;
  }): void;
  /** Gets what the filters read, unless it is here or on its way. */
  count(): void;
  /** Whether every card is in the list, once they are or it is clear that they are not coming soon. */
  need(): Promise<boolean>;
  /** Runs `change`, which may alter the list's height, with what a reader below the list sees held still. */
  still(change: () => void): void;
}

/** How long a reader waits for the data before the page says so. The download itself carries on. */
export const WAIT_MS = 10_000;
/** A drawing that stalls must not hold the data back for longer than this, as it does not hold the drawings. */
const DRAWINGS_MS = 5_000;

const NUMBERED_ONLY: boolean = false;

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
  const view = doc.defaultView;
  const build = list?.dataset.later;
  if (!list || !view || !build) return undefined;
  const pages = numberedPages(doc, list);
  let stale = false;
  const entries =
    pages?.entries ?? (COMBINED ? [] : [...list.querySelectorAll<HTMLElement>(".card:not([data-model])")]);
  const root = doc.documentElement;
  let on: Parameters<LaterCards["start"]>[0] | undefined;
  let waiting = entries.length;

  const read = async <T>(kind: "index" | "data"): Promise<T> => {
    const response = await fetch(`/assets/later-${kind}-${build}.json`, { priority: "low" });
    const file = response.ok ? ((await response.json()) as { build?: string }) : undefined;
    if (file?.build !== build) {
      stale = !!pages && (response.ok || response.status === 404 || response.status === 410);
      throw new Error(`no later ${kind}`);
    }
    return file as T;
  };

  /** The bag the address names: the filters hold on to its element. */
  const named = view.location.hash.slice(1);

  /** Runs `change` with what the reader is looking at held still, also while the browser settles card heights. Returns
   *  what it held. */
  const still = (
    change: (near?: HTMLElement) => void,
    among: readonly HTMLElement[] = entries,
  ): HTMLElement | undefined => {
    const top = (el: Element) => el.getBoundingClientRect().top;
    const below = [...among, ...doc.querySelectorAll<HTMLElement>("#packs ~ section")];
    const near =
      // The first whose heading is on screen.
      below.find(
        (el) => (el.querySelector("h2, h3") ?? el).getBoundingClientRect().bottom > 0 && top(el) < view.innerHeight,
      ) ?? below.findLast((el) => top(el) < 0);
    const spot = (): number | undefined => near && top(near);
    const before = spot();
    change(near);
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
    return near;
  };

  const { bar: controls, button } = controlButton(doc, `Load ${waiting} more cards`);
  button.dataset.laterLoad = "";
  // A hidden `.controls` keeps its room, so what is hidden is the paragraph around it.
  const offer = doc.createElement("p");
  offer.hidden = true;
  offer.append(controls);

  const fill = ({ cards }: { cards: readonly unknown[] }): void => {
    const pressed = doc.activeElement === button;
    if (NUMBERED_ONLY || pages) {
      pages?.read(cards);
      if (pressed) doc.querySelector<HTMLElement>("[data-facets-open]")?.focus();
    } else if (!COMBINED) {
      // Made in a document of its own, so no drawing is requested before its card is in the page.
      const made = buildCards(doc.implementation.createHTMLDocument(), cards);
      const held = still((near) => {
        entries.forEach((entry, i) => {
          const card = made[i] as HTMLElement;
          const [head, ...rest] = card.children;
          // The top row the reader is looking at, or has the focus in, stays as it is and the card grows around it. The
          // others are replaced: browsers count a card that changes size as movement, and a new one not.
          const keep = entry === near || entry.id === named || entry.contains(doc.activeElement);
          if (keep && head) {
            for (const { name, value } of card.attributes) entry.setAttribute(name, value);
            while (entry.lastChild !== entry.firstElementChild) entry.lastChild?.remove();
            entry.append(...rest);
          } else {
            entry.replaceWith(card);
            entries[i] = card;
          }
        });
        // The controls apply the active units to the new cards and re-measure scroll boxes on this event.
        doc.dispatchEvent(new view.Event("contentvisibilityautostatechange"));
        offer.hidden = true;
      });
      // The pressed button has gone, so the focus goes to a card on screen: the one held still, if it was a card.
      if (pressed)
        (entries.find((entry) => entry === held) ?? entries.at(-1))?.querySelector<HTMLElement>("h3 a")?.focus();
    }
    waiting = 0;
    offer.hidden = true;
    on?.joined();
  };

  const offerLoad = (): void => {
    if (!offer.hidden) return;
    still(() => {
      // The room the page keeps for the cards (`LATER_CSS`) goes, as they are not on their way.
      list.removeAttribute("data-later");
      offer.hidden = false;
    });
  };

  let counted: Promise<void> | undefined;
  const index = (): Promise<void> => {
    counted ??= read<{ rows: readonly LaterRow[] }>("index")
      .then(({ rows }) => {
        if (pages && (rows.length !== entries.length || rows.some(([slug], i) => entries[i]?.id !== `bag-${slug}`)))
          throw new Error("unexpected backpack index");
        on?.index(entries, rows);
      })
      .catch((error) => {
        counted = undefined;
        throw error;
      });
    return counted;
  };
  const count = (): void => void index().catch(() => {});
  let all: Promise<void> | undefined;
  const load = (): Promise<void> => {
    all ??= index()
      .then(() => read<{ cards: readonly unknown[] }>("data"))
      .then(fill)
      .catch((error) => {
        all = undefined;
        offerLoad();
        throw error;
      });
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
          if (!COMBINED && !pages) count();
          offerLoad();
          return;
        }
        const here = entries.some((entry) => {
          const { top, bottom } = entry.getBoundingClientRect();
          return entry.id === named || (bottom > 0 && top < view.innerHeight);
        });
        if (!here) {
          const drawings = [...list.querySelectorAll<HTMLImageElement>(".card:first-child img")];
          await Promise.race([pause(DRAWINGS_MS), Promise.all(drawings.map((img) => img.decode().catch(() => {})))]);
        }
        await load().catch(() => {});
      })();
    },
    still: (change) => (COMBINED || pages ? change() : void still(change, [])),
    count: COMBINED || pages ? () => {} : count,
    async need() {
      // Said on the button too: the status line is some screens above it.
      button.textContent = "Loading…";
      const came = await Promise.race([
        load().then(
          () => true,
          () => false,
        ),
        pause(WAIT_MS).then(() => false),
      ]);
      if (!came && (COMBINED || pages)) offer.hidden = true;
      else if (!came) button.textContent = `${waiting} backpacks didn’t load. Try again`;
      return came;
    },
  };
}
