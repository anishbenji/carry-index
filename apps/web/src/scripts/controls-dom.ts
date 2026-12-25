import type { StorageLike, ThemeChoice, UnitsChoice } from "./prefs.ts";
import {
  browserTimeZone,
  defaultUnits,
  parseTheme,
  parseUnits,
  readTheme,
  readUnits,
  safeLocalStorage,
  saveTheme,
  saveUnits,
  THEME_KEY,
  UNITS_KEY,
} from "./prefs.ts";

export interface ListingIsland {
  initListing: (doc: Document, pendingTrigger?: EventTarget | null) => void;
}

export interface ControlsOptions {
  storage?: StorageLike | null;
  /** The browser's time zone, which sets the default units (docs/units.md, rule 7); read from `Intl` by default. */
  timeZone?: string | undefined;
  /** Where the one-time reload after a failed island load is remembered (default: sessionStorage, if usable). */
  session?: StorageLike | null;
  /** Reloads the page (default: location.reload). */
  reload?: () => void;
  loadListing?: () => Promise<ListingIsland>;
  scheduleIdle?: (cb: () => void) => void;
}

/** The sessionStorage key that records the one reload after the listing island failed to load. */
export const ISLAND_RELOAD_KEY = "cj-island-reload";

const mountedDocs = new WeakSet<Document>();

/** The events that load the listing island on first interaction with its controls or the sortable table. */
const INTERACTIONS = ["pointerdown", "focusin", "change", "click", "comparison-filter"] as const;

/** The theme button's word for each choice, and the choice its next press makes: Auto, Light, Dark, Auto. */
const THEMES: readonly ThemeChoice[] = ["system", "light", "dark"];
const LABELS = ["Auto", "Light", "Dark"] as const;
export const THEME_LABELS: Readonly<Record<ThemeChoice, string>> = { system: "Auto", light: "Light", dark: "Dark" };
const NEXT_THEME: Readonly<Record<ThemeChoice, ThemeChoice>> = { system: "light", light: "dark", dark: "system" };

/** Sets or clears `:root[data-theme]` so `"system"` lets `prefers-color-scheme` win; writes only on a change. */
export function applyTheme(root: HTMLElement, choice: ThemeChoice): void {
  const next = choice === "light" || choice === "dark" ? choice : undefined;
  if (root.dataset.theme === next) return;
  if (next === undefined) delete root.dataset.theme;
  else root.dataset.theme = next;
}

/**
 * Switches every `<span data-i="<imperial text>">` between its metric text (kept in `data-m` the
 * first time it changes) and the imperial text the build wrote into `data-i`, writing a label only when its text
 * changes (a metric page load writes nothing at all: no label, no `data-m`, no root attribute). The imperial text is
 * worked out at build time from the maker's own figures where it prints them (docs/units.md, rule 1), so nothing is
 * converted here. The boot snippet saves the same `data-m` on the same spans. Only spans with `data-m`
 * have ever shown imperial text, so metric restores just those.
 */
export function applyUnits(doc: Document, choice: UnitsChoice): void {
  const root = doc.documentElement;
  const imperial = choice === "imperial";
  const changed = (root.dataset.units === "imperial") !== imperial;
  if (changed) {
    if (imperial) root.dataset.units = "imperial";
    else delete root.dataset.units;
  }

  for (const el of doc.querySelectorAll<HTMLElement>(imperial ? "[data-i]" : "[data-i][data-m]")) {
    const d = el.dataset;
    const shown = imperial ? d.i : d.m;
    if ((d.unit !== undefined && d.unit !== "g" && d.unit !== "mm" && d.unit !== "gpl") || !d.i || shown === undefined)
      continue;
    if (el.textContent === shown) continue;
    d.m ??= el.textContent ?? "";
    el.textContent = shown;
  }
  // A build status names a weight in the old units, so it goes quiet until the next switch.
  if (changed) for (const status of doc.querySelectorAll("[data-bsw-status]")) status.textContent = "";
}

/**
 * Says a card's chosen version in its status line under the build switch, when the switch changes the weight, label and
 * list price around it: "<version> weighs <weight>. <label>. List price <price>." (with " unverified" when `.unv` sits
 * beside a figure, and the label or price sentence omitted when there is none), in the units shown.
 */
export function sayBuild(input: HTMLInputElement): void {
  const card = input.closest(".card");
  const status = card?.querySelector("[data-bsw-status]");
  if (!card || !status) return;
  const fig = (sel: string) => {
    const el = card.querySelector(sel);
    const v = el?.textContent?.trim();
    return v ? (el?.parentElement?.querySelector(".unv") ? `${v} unverified` : v) : "";
  };
  const name = input.closest("label")?.textContent?.trim() ?? "";
  const weight = fig(`.bp[data-bp="${input.value}"] [data-g]`);
  // A version's label, when it has one, comes before its price.
  const first = card.querySelector(`.buy[data-bp="${input.value}"] > span:first-child`);
  const label = first?.querySelector(".price") ? "" : first?.textContent;
  const price = fig(`.buy[data-bp="${input.value}"] .price`);
  status.textContent = [
    name && (weight ? `${name} weighs ${weight}.` : `${name}.`),
    label && `${label}.`,
    price && `List price ${price}.`,
  ]
    .filter(Boolean)
    .join(" ");
}

/** The scroll boxes `syncScrollBoxes` keeps in or out of the tab order. */
const SCROLL_BOXES = ".table-scroll, .table-wrap, .chart-wrap, .media, .drawing-strip";

/** Whether a box's content is skipped until it is laid out (`content-visibility: auto`, listing.css). */
const skipped = (box: HTMLElement): boolean =>
  box.firstElementChild?.checkVisibility?.({ contentVisibilityAuto: true }) === false;

/** Whether a box has a height cap (the phone's comparison table), which it keeps whether or not it is laid out. */
const capped = (box: HTMLElement): boolean => Number.parseFloat(getComputedStyle(box).maxHeight) > 0;

/**
 * Whether a box scrolls. The height of a skipped box without a height cap is only the one reserved for it, so content
 * taller than it is no scroll. A skipped box may also report no overflow at all, as its content may not have been sized
 * yet, so one with a height cap is treated as scrolling, as a conservative fallback: its table is usually wider than
 * the screens the cap applies to, though not guaranteed (a smaller root font narrows it). Keeping the tab stop from
 * load means a keyboard never passes it before it is drawn; the resize observer then measures it for real and drops
 * the stop if it does not scroll.
 */
function boxScrolls(box: HTMLElement): boolean {
  if (box.scrollWidth > box.clientWidth) return true;
  // Read before the rest, as reading a size can lay a skipped box out.
  const tall = box.scrollHeight > box.clientHeight;
  return skipped(box) ? capped(box) : tall;
}

/**
 * Measures every scroll box (the tables' and the chart's) and returns the writes that take each out of the tab order
 * while its content fits and put it back once it scrolls. All reads come before any write, so one layout serves every
 * box, and a box already in the right state is not written.
 */
function scrollBoxWrites(doc: Document): () => void {
  const boxes = [...doc.querySelectorAll<HTMLElement>(SCROLL_BOXES)];
  const scrolls = boxes.map((box) => {
    const card = box.closest<HTMLElement>(".card");
    // From 900 px the listing lays a card's drawings out in full (listing.css), so their strip never scrolls.
    if (card && innerWidth > 899) return false;
    // Reading a size inside a card the browser has skipped lays that card out, and all of them at once is a long task on
    // a phone. Its strip counts as scrolling, as nearly all do there, and is measured when the card is drawn.
    return (card && skipped(card)) || boxScrolls(box);
  });
  return () => {
    boxes.forEach((box, i) => {
      if (scrolls[i] === box.hasAttribute("tabindex")) return;
      if (scrolls[i]) box.tabIndex = 0;
      else box.removeAttribute("tabindex");
    });
  };
}

/** Simple scroll-box sync for pages without `content-visibility: auto` (bag pages and home). */
function syncSimpleScrollBoxes(doc: Document): void {
  const boxes = [...doc.querySelectorAll<HTMLElement>(".table-wrap, .media")];
  const scrolls = boxes.map(
    (b) =>
      !(b.closest(".card") && innerWidth > 899) && (b.scrollWidth > b.clientWidth || b.scrollHeight > b.clientHeight),
  );
  boxes.forEach((b, i) => {
    if (scrolls[i] === b.hasAttribute("tabindex")) return;
    if (scrolls[i]) b.tabIndex = 0;
    else b.removeAttribute("tabindex");
  });
}

function observeSimpleScrollBoxes(doc: Document, view: (Window & typeof globalThis) | null): void {
  const Resize = view?.ResizeObserver;
  if (!Resize) return;
  const observer = new Resize(() => syncSimpleScrollBoxes(doc));
  for (const box of doc.querySelectorAll(".table-wrap, .media")) {
    observer.observe(box);
    if (box.firstElementChild) observer.observe(box.firstElementChild);
  }
}

/** Keeps each scroll box in the tab order only while it scrolls, so a keyboard stops only where it can scroll. */
export function syncScrollBoxes(doc: Document): void {
  scrollBoxWrites(doc)();
}

const press = (btn: Element, on: boolean): void => {
  if (btn.getAttribute("aria-pressed") !== String(on)) btn.setAttribute("aria-pressed", String(on));
};

function syncThemeButtons(doc: Document, theme: ThemeChoice): void {
  const label = THEME_LABELS[theme];
  for (const el of doc.querySelectorAll<HTMLElement>("[data-theme-label]")) {
    if (el.textContent !== label) el.textContent = label;
  }
  for (const btn of doc.querySelectorAll<HTMLElement>("[data-theme-set]")) {
    press(btn, parseTheme(btn.dataset.themeSet) === theme);
  }
}

function syncThemeControls(doc: Document, theme: ThemeChoice): void {
  syncThemeButtons(doc, theme);
  for (const select of doc.querySelectorAll<HTMLSelectElement>("[data-theme-select]")) {
    if (select.value !== theme) select.value = theme;
  }
}

function syncUnitsButtons(doc: Document, units: UnitsChoice): void {
  for (const btn of doc.querySelectorAll<HTMLElement>("[data-units-set]")) {
    press(btn, parseUnits(btn.dataset.unitsSet) === units);
  }
}

function syncUnitsControls(doc: Document, units: UnitsChoice): void {
  syncUnitsButtons(doc, units);
  for (const select of doc.querySelectorAll<HTMLSelectElement>("[data-units-select]")) {
    if (select.value !== units) select.value = units;
  }
}

/**
 * Synchronises the theme button's label (`[data-theme-label]`), button `aria-pressed` and `<select>` values with the
 * active theme and units.
 */
export function syncPrefControls(doc: Document, theme: ThemeChoice, units: UnitsChoice): void {
  // Each is written only when it differs: the page as built already shows the defaults, so a default load writes none.
  syncThemeControls(doc, theme);
  syncUnitsControls(doc, units);
}

/**
 * Moves the fabric notes' row of pages, never the page, until `link` is wholly in view, clear of the fade at the row's
 * end (as wide as its end padding) and, while the row stays scrolled, of the same fade at its start. A browser leaves a link that is partly in view where it is, cut off.
 */
function revealInRow(link: Element): void {
  revealMove(link)();
}

/** Measures `revealInRow`'s move without making it, and returns the write that makes it. */
function revealMove(link: Element): () => void {
  const row = link.closest<HTMLElement>(".sheet-nav");
  const view = link.ownerDocument.defaultView;
  if (!row || !view) return () => {};
  const edges = row.getBoundingClientRect();
  const box = link.getBoundingClientRect();
  const fade = Number.parseFloat(view.getComputedStyle(row).paddingRight) || 0;
  const over = box.right - (edges.right - fade);
  const by = over > 0 ? over : box.left < edges.left + fade && row.scrollLeft > 0 ? box.left - (edges.left + fade) : 0;
  return () => {
    if (by !== 0) row.scrollLeft += by;
  };
}

/** Marks a scrolled row (`data-scrolled`), so the stylesheet fades its start only while something is cut off there. */
function markScrolled(row: Element): void {
  row.toggleAttribute("data-scrolled", row.scrollLeft > 0);
}

/** Whether `el` carries keyboard-style focus (`:focus-visible`), falling back to true if unsupported. */
function isKeyboardFocused(el: Element): boolean {
  try {
    return el.matches(":focus-visible");
  } catch {
    return true;
  }
}

/**
 * The row opens with the current page's link in view, keeps each focused link in view (WCAG 2.4.11), and says when it
 * is scrolled from its start.
 */
export function followSheetNav(doc: Document): void {
  sheetNavStart(doc)();
}

/**
 * Measures the opening move `followSheetNav` makes and returns the rest of it (the move, the marks and the listeners),
 * so `initThemeControls` can measure everything it needs before it writes anything.
 */
function sheetNavStart(doc: Document): () => void {
  // Keep an already-focused link in view if the visitor tabbed in before controls loaded; leave an in-progress pointer
  // press in place so mouseup still lands on the link; otherwise reveal the current page's link.
  const focused = doc.activeElement instanceof Element ? doc.activeElement.closest(".sheet-nav a") : null;
  const initial = focused
    ? isKeyboardFocused(focused)
      ? focused
      : null
    : doc.querySelector(".sheet-nav [aria-current]");
  const move = initial ? revealMove(initial) : () => {};
  return () => follow(doc, focused, initial, move);
}

function follow(doc: Document, focused: Element | null, initial: Element | null, move: () => void): void {
  const initialRow = initial?.closest<HTMLElement>(".sheet-nav") ?? null;
  move();
  const ownScroll = initialRow?.scrollLeft ?? 0;
  let userMoved = false;
  const rows = [...doc.querySelectorAll<HTMLElement>(".sheet-nav")];
  const scrolled = rows.map((row) => row.scrollLeft > 0);
  rows.forEach((row, i) => {
    row.toggleAttribute("data-scrolled", scrolled[i]);
  });
  for (const row of rows) {
    row.addEventListener(
      "scroll",
      () => {
        if (row === initialRow && Math.abs(row.scrollLeft - ownScroll) > 1) userMoved = true;
        markScrolled(row);
      },
      { passive: true },
    );
  }
  // Reveal keyboard-focused links, but do not move the row mid-click when a pointer press focuses a link in the fade.
  let pointer = false;
  const clearPointer = () => {
    pointer = false;
  };
  doc.addEventListener(
    "pointerdown",
    () => {
      pointer = true;
      userMoved = true;
    },
    true,
  );
  doc.addEventListener("pointerup", clearPointer, true);
  doc.addEventListener("pointercancel", clearPointer, true);
  doc.addEventListener(
    "keydown",
    () => {
      clearPointer();
      userMoved = true;
    },
    true,
  );
  doc.addEventListener("focusin", (event) => {
    userMoved = true;
    if (!pointer && event.target instanceof Element) revealInRow(event.target);
  });
  // Re-check the initial reveal once webfont metrics settle, unless the visitor has already scrolled or interacted.
  // Fonts already loaded means the reveal above measured the final metrics, so there is nothing to re-check (and a
  // promise already settled would run it in this task, a second layout). Otherwise the re-check waits for the next
  // frame, so its read is the layout that frame does anyway, not one more in the promise's own task.
  if (initial && initialRow && doc.fonts?.ready && doc.fonts.status !== "loaded") {
    const view = doc.defaultView;
    const recheck = (): void => {
      if (userMoved) return;
      if (focused && doc.activeElement !== focused) return;
      if (!focused && doc.activeElement instanceof Element && doc.activeElement.closest(".sheet-nav")) return;
      revealInRow(initial);
      markScrolled(initialRow);
    };
    void doc.fonts.ready.then(() => {
      if (view) view.requestAnimationFrame(recheck);
      else recheck();
    });
  }
}

/** A reader's place in the listing: the id of the card or section they are reading, how far down the screen it starts, and
 *  the page's scroll position. It starts with `#` for `listing.css` (see `boot.ts`). */
const PLACE = /#place;([\w-]+);(-?\d+\.\d\d);(\d+\.\d\d);$/;

// Firefox and WebKit deliver this event to ancestors only during capture.
const VISIBILITY_CHANGE = "contentvisibilityautostatechange";

/**
 * Keeps the reader's place in the history entry's own state, and brings them back to it. A new document forgets the
 * heights of skipped cards (`listing.css`), so on a reload, or Back without the back/forward cache, the browser's scroll
 * position is over other content. The place is written while the page is open, because Chromium drops what a page writes
 * in `pagehide` on a reload or a Back from another site.
 */
function keepPlace(doc: Document, view: Window): void {
  const { history } = view;
  const root = doc.documentElement;
  const { dataset } = root;
  // The cards drawn on this visit, whose heights are real (or were, before a resize or a switch of units). A drag of the scroll bar passes over others, which a return
  // would lay out at their real heights before the controls can make up the difference, so it keeps no place.
  const drawn = new WeakSet<EventTarget>();
  const markDrawn = (): void => {
    for (const card of doc.querySelectorAll<HTMLElement>("#packs .card")) if (!skipped(card)) drawn.add(card);
  };
  doc.addEventListener(
    VISIBILITY_CHANGE,
    (event) => {
      if (!(event as ContentVisibilityAutoStateChangeEvent).skipped) drawn.add(event.target as EventTarget);
    },
    true,
  );
  // The cards drawn from the start, read on the first scroll as reading them now could force a layout. Any drawn and
  // skipped again before this script ran are missed, and the browser's own return is kept.
  view.addEventListener("scroll", markDrawn, { once: true });
  let pending = false;
  const save = (): void => {
    if (pending) return;
    const held: unknown = history.state;
    if (held !== null && !(typeof held === "string" && held.search(PLACE) === 0)) return;
    const y = view.scrollY;
    // The last to start above the middle of the screen is the one being read.
    let el: Element | undefined;
    let elTop = 0;
    if (y > 0) {
      markDrawn();
      const above = [...doc.querySelectorAll("main > section[id], #packs .card:not([hidden])")]
        .map((found) => [found, found.getBoundingClientRect().top] as const)
        .filter(([, top]) => top <= view.innerHeight / 2);
      // A return to a filtered numbered list restores this place once all its cards are in (`pending`), so none need be
      // drawn here. WebKit leaves out cards that a fast scroll passes.
      const filtered = doc.querySelector("[data-later]") && view.location.search;
      if (filtered || above.every(([found]) => !found.matches(".card") || drawn.has(found))) {
        const last = above.at(-1);
        if (last) [el, elTop] = last;
      }
    }
    const place = el ? `#place;${el.id};${elTop.toFixed(2)};${y.toFixed(2)};` : null;
    if (place !== held) history.replaceState(place, "");
  };
  // The page also moves without a scroll: as the cards a scroll reached are drawn, and on a switch of units, a filter, a
  // sort or a resize. Held back, as browsers limit how often a page may call `replaceState`.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const soon = (): void => {
    clearTimeout(timer);
    timer = setTimeout(save, 200);
  };
  doc.addEventListener("scrollend", save);
  for (const type of ["scrollend", "click", "change", "resize"]) view.addEventListener(type, soon);
  // The reader may have scrolled already.
  soon();

  const js = dataset.js ?? "";
  const at = js.indexOf("#place;");
  if (at < 0) return;
  const [, id = "", top, y] = PLACE.exec(js) ?? [];
  // Numbered lists replace the other-page links with filtered cards asynchronously. WebKit can
  // otherwise anchor to a card in the unfiltered list, and scrollend can save that wrong place.
  const other = doc.querySelector("[data-other]");
  const packs = other?.parentElement;
  if (packs && view.location.search) {
    pending = true;
    root.style.overflowAnchor = "none";
    const observer = new MutationObserver(() => {
      if (other.isConnected) return;
      // The heading and count also change height. Reveal the new list at its final position.
      if (doc.activeElement === doc.body && !dataset.t && !dataset.w) packs.style.visibility = "hidden";
      ready();
    });
    observer.observe(packs, { childList: true });
    // A failed script or data request must still release the full layout.
    const timeout = setTimeout(ready, 10_000);
    function ready() {
      observer.disconnect();
      clearTimeout(timeout);
      view.requestAnimationFrame(restore);
    }
  } else {
    markDrawn();
    view.requestAnimationFrame(restore);
  }

  // Two frames on: a page loaded in the background draws its cards, which is what keeps their heights, in the first.
  function restore() {
    view.requestAnimationFrame(() => {
      const el = pending && other?.isConnected ? null : doc.getElementById(id);
      if (pending && packs) {
        packs.style.visibility = "";
        root.style.overflowAnchor = "";
        markDrawn();
        soon();
      }
      // Only where the browser itself put the page, and only before the reader has pressed or focused anything: moving
      // the page under a press, or away from the focus, would be worse than the wrong place. A finger still down is not
      // yet an activation, so the boot snippet marks a touch.
      // Chromium may go by an element it noted rather than by the number, so on a numbered list any position no wheel
      // has moved is the browser's own.
      const untouched =
        (Math.abs(view.scrollY - Math.min(Number(y), root.scrollHeight - view.innerHeight)) < 2 ||
          (!dataset.w && doc.querySelector("[data-later]"))) &&
        (doc.activeElement ?? doc.body) === doc.body &&
        !view.navigator.userActivation?.hasBeenActive &&
        !dataset.t &&
        !(pending && dataset.w);
      pending = false;
      if (el && untouched) view.scrollBy({ top: el.getBoundingClientRect().top - Number(top), behavior: "instant" });
      // Drawn once, the cards keep their heights when they skip again. Those on screen stay as they are: Chromium
      // counts a box that turns back to `auto` there as a layout shift.
      for (const box of doc.querySelectorAll<HTMLElement>("#packs .card, .chart, .table-scroll")) {
        const { top, bottom } = box.getBoundingClientRect();
        if (top < view.innerHeight && bottom > 0) box.style.contentVisibility = "visible";
      }
      dataset.js = js.slice(0, at);
    });
  }
}

// A theme change swaps the colour variables at once, so a colour transition would trail the rest of the page: the
// stylesheet turns transitions off under `theme-switching`, held for two frames (the styles are recalculated in
// between). A change that follows before then starts the two frames again.
function createTransitionHold(root: HTMLElement, view: (Window & typeof globalThis) | null): () => void {
  let switches = 0;
  return () => {
    if (!view) return;
    const latest = ++switches;
    root.classList.add("theme-switching");
    view.requestAnimationFrame(() =>
      view.requestAnimationFrame(() => {
        if (latest === switches) root.classList.remove("theme-switching");
      }),
    );
  };
}

function setupTheme(
  doc: Document,
  storage: StorageLike | null,
  onChange: (() => void) | undefined,
  syncControls: (doc: Document, theme: ThemeChoice) => void,
) {
  const root = doc.documentElement;
  const view = doc.defaultView;
  const holdTransitions = createTransitionHold(root, view);
  // Under Auto the system changes the theme, with no call to setTheme; fixed Light/Dark ignores system changes.
  view?.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    if (parseTheme(root.dataset.theme) === "system") {
      holdTransitions();
      onChange?.();
    }
  });

  const syncTheme = (): void => {
    const theme = storage ? readTheme(storage) : parseTheme(root.dataset.theme);
    if (theme !== parseTheme(root.dataset.theme)) holdTransitions();
    applyTheme(root, theme);
    syncControls(doc, theme);
    onChange?.();
  };

  const setTheme = (choice: ThemeChoice): void => {
    holdTransitions();
    applyTheme(root, choice);
    saveTheme(storage, choice);
    syncControls(doc, choice);
    onChange?.();
  };

  return { root, view, syncTheme, setTheme };
}

function revealPrefs(doc: Document): void {
  for (const el of doc.querySelectorAll<HTMLElement>('[data-controls="prefs"]')) {
    if (el.hidden) el.hidden = false;
  }
}

function observeScrollBoxes(doc: Document, view: (Window & typeof globalThis) | null): void {
  // A box's size follows the window, and its content's the units and the font: check again whenever either resizes.
  const Resize = view?.ResizeObserver;
  if (!Resize) return;
  const sync = () => syncScrollBoxes(doc);
  const observer = new Resize(sync);
  // A card drawn again at the size it had before tells no resize observer.
  doc.addEventListener(VISIBILITY_CHANGE, sync, true);
  for (const box of doc.querySelectorAll(SCROLL_BOXES)) {
    observer.observe(box);
    if (box.firstElementChild) observer.observe(box.firstElementChild);
  }
}

function wireThemeButtons(doc: Document, root: HTMLElement, setTheme: (choice: ThemeChoice) => void): void {
  doc.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    // The header's one theme button moves to the next choice and says it (a status line, so it is announced).
    if (target?.closest("[data-theme-cycle]")) {
      const next = NEXT_THEME[parseTheme(root.dataset.theme)];
      setTheme(next);
      for (const status of doc.querySelectorAll<HTMLElement>("[data-theme-status]")) {
        status.textContent = `Theme: ${THEME_LABELS[next]}`;
      }
      return;
    }
    const themeBtn = target?.closest<HTMLElement>("[data-theme-set]");
    if (themeBtn) setTheme(parseTheme(themeBtn.dataset.themeSet));
  });
}

function wireThemeEvents(doc: Document, root: HTMLElement, setTheme: (choice: ThemeChoice) => void): void {
  wireThemeButtons(doc, root, setTheme);
  doc.addEventListener("change", (event) => {
    const target = event.target;
    if (target instanceof HTMLSelectElement && target.hasAttribute("data-theme-select")) {
      setTheme(parseTheme(target.value));
    }
  });
}

function wireUnitsAndBuilds(
  doc: Document,
  storage: StorageLike | null,
  currentUnits: () => UnitsChoice,
  syncControls: (doc: Document, units: UnitsChoice) => void,
  onChange?: () => void,
  onSelect?: (setUnits: (choice: UnitsChoice) => void) => void,
): () => void {
  const syncUnits = (): void => {
    const units = currentUnits();
    applyUnits(doc, units);
    syncControls(doc, units);
    onChange?.();
  };

  const setUnits = (choice: UnitsChoice): void => {
    applyUnits(doc, choice);
    saveUnits(storage, choice);
    syncControls(doc, choice);
    onChange?.();
  };

  doc.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const unitsBtn = target?.closest<HTMLElement>("[data-units-set]");
    if (unitsBtn) setUnits(parseUnits(unitsBtn.dataset.unitsSet));
  });

  doc.addEventListener("change", (event) => {
    const target = event.target;
    if (target instanceof HTMLInputElement && target.closest(".bsw")) {
      sayBuild(target);
      onChange?.();
    }
  });
  onSelect?.(setUnits);

  return syncUnits;
}

function mountListingSurface(doc: Document, view: (Window & typeof globalThis) | null, options: ControlsOptions): void {
  // Only load the listing island on pages that actually carry listing cards or a sortable table.
  const hasListingSurface = doc.querySelector('[data-facet-list="backpacks"], table[data-sortable]') !== null;
  if (!hasListingSurface) return;

  const listingControls = () => doc.querySelectorAll<HTMLElement>('[data-controls="listing"]');
  for (const el of listingControls()) {
    el.hidden = false;
  }

  const loadListing = options.loadListing ?? (() => import("./listing.ts"));
  // The island loads on first interaction with the listing controls or the sortable table (ADR-0017: the listing's
  // JavaScript before a widget opens is the controls script alone). A caller may also schedule it, as tests do.

  const session =
    options.session !== undefined
      ? options.session
      : (() => {
          try {
            return typeof sessionStorage === "undefined" ? null : sessionStorage;
          } catch {
            return null;
          }
        })();
  const reload = options.reload ?? (() => doc.defaultView?.location.reload());

  // A deploy can remove the hashed island a page loaded before it (architecture doc, caching): a failed import
  // reloads the page once, remembered in sessionStorage so it cannot loop; if the reloaded page fails too, or the
  // reload cannot be remembered, the listing controls are hidden rather than left inert.
  const onLoadFailed = (): void => {
    // Unlike an absent key, a blocked read must never trigger another reload.
    let retry = false;
    try {
      if (session?.getItem(ISLAND_RELOAD_KEY) === null) {
        session.setItem(ISLAND_RELOAD_KEY, "1");
        retry = true;
      }
    } catch {
      // Storage is blocked. Leave the static page usable.
    }
    if (retry) {
      reload();
      return;
    }
    for (const el of listingControls()) el.hidden = true;
  };

  let loading = false;
  // The latest header click while the island loads, replayed once it mounts (a mouse's first click starts the load on
  // pointerdown and lands before the import resolves). A build-class chip is toggled at once instead, so every chip
  // click counts and the island starts from the chips' pressed states.
  let pendingTrigger: Element | null = null;
  const triggerLoad = (): void => {
    if (loading) return;
    loading = true;
    void loadListing()
      .then((island) => {
        for (const type of INTERACTIONS) doc.removeEventListener(type, onInteract, true);
        try {
          session?.removeItem(ISLAND_RELOAD_KEY);
        } catch {}
        island.initListing(doc, pendingTrigger);
        pendingTrigger = null;
      })
      .catch(onLoadFailed);
  };

  const onInteract = (event: Event): void => {
    const target = event.target instanceof Element ? event.target : null;
    // The sort buttons ship in the static HTML and are revealed by controls; focusing or clicking a header button
    // or `.table-scroll` (while it scrolls) starts the listing island load.
    if (!target?.closest('[data-controls="listing"], table[data-sortable], .table-scroll')) return;
    if (event.type === "click" && target.closest("th[data-sort-key]")) pendingTrigger = target;
    triggerLoad();
  };

  for (const type of INTERACTIONS) doc.addEventListener(type, onInteract, true);
  // Large-list scripts dispatch this event on `doc` after adding or restoring cards so active units apply without duplicating `applyUnits`.
  doc.addEventListener(
    VISIBILITY_CHANGE,
    (event) => {
      if (event.target === doc) applyUnits(doc, parseUnits(doc.documentElement.dataset.units));
    },
    true,
  );
  options.scheduleIdle?.(triggerLoad);
  if (view?.history) keepPlace(doc, view);
}

/**
 * Back from the sources to the number a keyboard reader followed there. No browser returns the focus on a Back within a
 * page, so the history entry notes which number was followed and Back focuses it. Any other link within the page, or a
 * press by mouse or touch (`detail` counts its clicks), notes -1, which is no number.
 */
function keepSourceNumber(doc: Document, view: Window): void {
  const numbers = [...doc.querySelectorAll<HTMLElement>("sup a")];
  doc.addEventListener("click", (event) => {
    const link = event.target instanceof Element && event.target.closest<HTMLElement>('a[href^="#"]');
    if (link) view.history.replaceState(event.detail ? -1 : numbers.indexOf(link), "");
  });
  view.addEventListener("popstate", ({ state }) => numbers[state]?.focus({ preventScroll: true }));
}

/**
 * Theme switching, the footer’s units label, the fabric notes’ horizontal page strip, scroll-box tab stops and the way
 * back from a source.
 */
export function initThemeControls(doc: Document, options: ControlsOptions = {}): void {
  if (mountedDocs.has(doc)) return;
  mountedDocs.add(doc);

  const storage = options.storage !== undefined ? options.storage : safeLocalStorage();
  const { root, view, syncTheme, setTheme } = setupTheme(doc, storage, undefined, syncThemeControls);

  if (root.dataset.units === undefined && doc.querySelector(".site-footer .foot-i")) {
    const timeZone = "timeZone" in options ? options.timeZone : browserTimeZone();
    if (defaultUnits(timeZone) === "imperial") root.dataset.units = "imperial";
  }
  syncTheme();
  const startNav = sheetNavStart(doc);
  const placeBoxes = scrollBoxWrites(doc);
  startNav();
  placeBoxes();
  revealPrefs(doc);
  wireThemeEvents(doc, root, setTheme);
  observeScrollBoxes(doc, view);
  if (view) keepSourceNumber(doc, view);

  view?.addEventListener("pageshow", (event) => {
    if ((event as PageTransitionEvent).persisted) syncTheme();
  });
}

function mountControls(
  doc: Document,
  storage: StorageLike | null,
  currentUnits: () => UnitsChoice,
  syncThemeUi: (doc: Document, theme: ThemeChoice) => void,
  syncUnitsUi: (doc: Document, units: UnitsChoice) => void,
  wireTheme: (doc: Document, root: HTMLElement, setTheme: (choice: ThemeChoice) => void) => void,
  syncBoxes: (doc: Document) => void,
  observeBoxes: (doc: Document, view: (Window & typeof globalThis) | null) => void,
  onSelect?: (setUnits: (choice: UnitsChoice) => void) => void,
  onChange?: () => void,
): (Window & typeof globalThis) | null {
  const { root, view, syncTheme, setTheme } = setupTheme(doc, storage, onChange, syncThemeUi);
  const syncUnits = wireUnitsAndBuilds(doc, storage, currentUnits, syncUnitsUi, onChange, onSelect);
  const syncFromStorage = (): void => {
    syncTheme();
    syncUnits();
  };

  syncFromStorage();
  syncBoxes(doc);
  revealPrefs(doc);
  wireTheme(doc, root, setTheme);
  observeBoxes(doc, view);

  view?.addEventListener("pageshow", (event) => {
    if ((event as PageTransitionEvent).persisted) syncFromStorage();
  });
  // The page's own script, if it has one (`assembleSite` in build/site.ts, e.g. `/bags`).
  for (const late of doc.querySelectorAll("template")) if (!late.attributes.length) late.after(late.content);
  return view;
}

function mountBagControls(doc: Document, options: ControlsOptions): (Window & typeof globalThis) | null {
  const storage = options.storage !== undefined ? options.storage : safeLocalStorage();
  const timeZone = "timeZone" in options ? options.timeZone : browserTimeZone();
  return mountControls(
    doc,
    storage,
    () => (storage ? readUnits(storage, timeZone) : parseUnits(doc.documentElement.dataset.units)),
    syncThemeControls,
    syncUnitsControls,
    wireThemeEvents,
    syncScrollBoxes,
    observeScrollBoxes,
    (setUnits) => {
      doc.addEventListener("change", (event) => {
        const target = event.target;
        if (target instanceof HTMLSelectElement && target.hasAttribute("data-units-select")) {
          setUnits(parseUnits(target.value));
        }
      });
    },
  );
}

/**
 * Controls for pages already booted by the full boot snippet, so those entries need not ship `<select>` preference
 * handlers. Listing controls pass `fallbackUnits` so persisted bfcache restores after clearing storage still fall back
 * to the timezone default rather than the unit active at boot.
 */
function mountBootedControls(
  doc: Document,
  syncBoxes: (doc: Document) => void,
  observeBoxes: (doc: Document, view: (Window & typeof globalThis) | null) => void,
  onChange?: () => void,
  fallbackUnits?: () => UnitsChoice,
): { view: (Window & typeof globalThis) | null; setTheme: (t: ThemeChoice, save?: boolean) => void } {
  const root = doc.documentElement;
  const view = doc.defaultView;
  let storage: StorageLike | null = null;
  try {
    storage = localStorage;
  } catch {}
  const get = (k: string): string | null => {
    try {
      return storage?.getItem(k) ?? null;
    } catch {
      return null;
    }
  };
  const set = (k: string, v?: string): void => {
    try {
      v ? storage?.setItem(k, v) : storage?.removeItem(k);
    } catch {}
  };
  const fallback = parseUnits(root.dataset.units);
  const hold = createTransitionHold(root, view);
  const setTheme = (t: ThemeChoice, save?: boolean): void => {
    if (save || t !== parseTheme(root.dataset.theme)) hold();
    applyTheme(root, t);
    if (save) set(THEME_KEY, t === "system" ? "" : t);
    const label = LABELS[THEMES.indexOf(t)] as string;
    for (const el of doc.querySelectorAll("[data-theme-label]")) {
      if (el.textContent !== label) el.textContent = label;
    }
    onChange?.();
  };
  const setUnits = (u: UnitsChoice, save?: boolean): void => {
    applyUnits(doc, u);
    if (save) set(UNITS_KEY, u);
    for (const btn of doc.querySelectorAll<HTMLElement>("[data-units-set]"))
      press(btn, parseUnits(btn.dataset.unitsSet) === u);
    onChange?.();
  };
  const sync = (): void => {
    setTheme(parseTheme(storage ? get(THEME_KEY) : root.dataset.theme));
    const saved = storage ? get(UNITS_KEY) : null;
    setUnits(
      saved === "metric" || saved === "imperial"
        ? saved
        : storage
          ? fallbackUnits
            ? fallbackUnits()
            : fallback
          : parseUnits(root.dataset.units),
    );
  };
  view?.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    if (parseTheme(root.dataset.theme) === "system") {
      hold();
      onChange?.();
    }
  });
  sync();
  syncBoxes(doc);
  for (const el of doc.querySelectorAll<HTMLElement>('[data-controls="prefs"]')) el.hidden = false;
  doc.addEventListener("click", (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (t?.closest("[data-theme-cycle]")) {
      const i = (THEMES.indexOf(parseTheme(root.dataset.theme)) + 1) % 3;
      setTheme(THEMES[i] as ThemeChoice, true);
      for (const s of doc.querySelectorAll("[data-theme-status]")) s.textContent = `Theme: ${LABELS[i]}`;
      return;
    }
    const u = t?.closest<HTMLElement>("[data-units-set]");
    if (u) setUnits(parseUnits(u.dataset.unitsSet), true);
  });
  doc.addEventListener("change", (e) => {
    const t = e.target;
    if (t instanceof HTMLInputElement && t.closest(".bsw")) {
      sayBuild(t);
      onChange?.();
    }
  });
  observeBoxes(doc, view);
  view?.addEventListener("pageshow", (e) => {
    if ((e as PageTransitionEvent).persisted) sync();
  });
  return { view, setTheme };
}

export function initBootedBagControls(doc: Document, onChange?: () => void): void {
  mountBootedControls(doc, syncSimpleScrollBoxes, observeSimpleScrollBoxes, onChange);
}

/**
 * Booted listing controls: shared booted preference/build controls plus `[data-theme-set]`, timezone-default units
 * fallback on persisted pageshow, content-visibility scroll boxes, bare-template script activation, lazy listing
 * island loader and return-to-your-bag state.
 */
export function initBootedListingControls(doc: Document, timeZone?: string): void {
  const { view, setTheme } = mountBootedControls(
    doc,
    syncScrollBoxes,
    observeScrollBoxes,
    () => {
      const theme = parseTheme(doc.documentElement.dataset.theme);
      for (const btn of doc.querySelectorAll<HTMLElement>("[data-theme-set]"))
        press(btn, parseTheme(btn.dataset.themeSet) === theme);
    },
    () => defaultUnits(timeZone ?? browserTimeZone()),
  );
  doc.addEventListener("click", (e) => {
    const btn = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-theme-set]") : null;
    if (btn) setTheme(parseTheme(btn.dataset.themeSet), true);
  });
  for (const late of doc.querySelectorAll("template")) if (!late.attributes.length) late.after(late.content);
  mountListingSurface(doc, view, {});
}

export { syncSimpleScrollBoxes };

/**
 * Controls for bag pages: theme and unit switching, build-switch announcements, and scroll-box tab stops.
 * No fabric-note strip, no listing island loader, and no return-to-bag state.
 */
export function initBagControls(doc: Document, options: ControlsOptions = {}): void {
  if (mountedDocs.has(doc)) return;
  mountedDocs.add(doc);
  mountBagControls(doc, options);
}

/**
 * Controls for listing pages: bag-page controls plus the lazy listing island loader and return-to-your-bag state.
 */
export function initListingControls(doc: Document, options: ControlsOptions = {}): void {
  if (mountedDocs.has(doc)) return;
  mountedDocs.add(doc);
  const view = mountBagControls(doc, options);
  mountListingSurface(doc, view, options);
}
