import type { StorageLike, ThemeChoice, UnitsChoice } from "./prefs.ts";
import { parseTheme, parseUnits, readTheme, readUnits, safeLocalStorage, saveTheme, saveUnits } from "./prefs.ts";
import { formatImperial, formatMetric, parseCanonicalValue, parseUnit } from "./units.ts";

export interface ListingIsland {
  initListing: (doc: Document, pendingTrigger?: EventTarget | null) => void;
}

export interface ControlsOptions {
  storage?: StorageLike | null;
  loadListing?: () => Promise<ListingIsland>;
  scheduleIdle?: (cb: () => void) => void;
}

const mountedDocs = new WeakSet<Document>();

/** Sets or clears `:root[data-theme]` so `"system"` lets `prefers-color-scheme` win. */
export function applyTheme(root: HTMLElement, choice: ThemeChoice): void {
  if (choice === "light" || choice === "dark") root.dataset.theme = choice;
  else delete root.dataset.theme;
}

/** Converts every valid `<span data-unit="g|l|mm" data-v="<number>">` between metric and imperial. */
export function applyUnits(doc: Document, choice: UnitsChoice): void {
  const root = doc.documentElement;
  if (choice === "imperial") root.dataset.units = "imperial";
  else delete root.dataset.units;

  const spans = doc.querySelectorAll<HTMLElement>("[data-unit][data-v]");
  for (const el of spans) {
    const unit = parseUnit(el.dataset.unit);
    const value = parseCanonicalValue(el.dataset.v);
    if (!unit || value === null) continue;
    if (el.dataset.m === undefined) el.dataset.m = el.textContent ?? "";
    el.textContent = choice === "imperial" ? formatImperial(unit, value) : el.dataset.m || formatMetric(unit, value);
  }
}

/** Synchronises button `aria-pressed` and `<select>` values with the active theme and units. */
export function syncPrefControls(doc: Document, theme: ThemeChoice, units: UnitsChoice): void {
  for (const btn of doc.querySelectorAll<HTMLElement>("[data-theme-set]")) {
    btn.setAttribute("aria-pressed", String(parseTheme(btn.dataset.themeSet) === theme));
  }
  for (const btn of doc.querySelectorAll<HTMLElement>("[data-units-set]")) {
    btn.setAttribute("aria-pressed", String(parseUnits(btn.dataset.unitsSet) === units));
  }
  for (const select of doc.querySelectorAll<HTMLSelectElement>("[data-theme-select]")) {
    select.value = theme;
  }
  for (const select of doc.querySelectorAll<HTMLSelectElement>("[data-units-select]")) {
    select.value = units;
  }
}

function defaultScheduleIdle(cb: () => void): void {
  const win = typeof window !== "undefined" ? window : undefined;
  const ric = win && "requestIdleCallback" in win ? win.requestIdleCallback : undefined;
  if (typeof ric === "function") {
    ric(() => cb(), { timeout: 300 });
  } else {
    setTimeout(cb, 120);
  }
}

/**
 * Reveals preference controls (`[data-controls="prefs"]`), wires theme and units switching, and schedules the lazy
 * listing island (`[data-list="builds"]` / `table[data-sortable]`) on idle or first interaction.
 */
export function initControls(doc: Document, options: ControlsOptions = {}): void {
  if (mountedDocs.has(doc)) return;
  mountedDocs.add(doc);

  const storage = options.storage !== undefined ? options.storage : safeLocalStorage();
  const root = doc.documentElement;

  const syncFromStorage = (): void => {
    const theme = storage ? readTheme(storage) : parseTheme(root.dataset.theme);
    const units = storage ? readUnits(storage) : parseUnits(root.dataset.units);
    applyTheme(root, theme);
    applyUnits(doc, units);
    syncPrefControls(doc, theme, units);
  };

  syncFromStorage();

  for (const el of doc.querySelectorAll<HTMLElement>('[data-controls="prefs"]')) {
    el.hidden = false;
  }

  const setTheme = (choice: ThemeChoice): void => {
    applyTheme(root, choice);
    saveTheme(storage, choice);
    syncPrefControls(doc, choice, parseUnits(root.dataset.units));
  };

  const setUnits = (choice: UnitsChoice): void => {
    applyUnits(doc, choice);
    saveUnits(storage, choice);
    syncPrefControls(doc, parseTheme(root.dataset.theme), choice);
  };

  doc.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const themeBtn = target?.closest<HTMLElement>("[data-theme-set]");
    if (themeBtn) {
      setTheme(parseTheme(themeBtn.dataset.themeSet));
      return;
    }
    const unitsBtn = target?.closest<HTMLElement>("[data-units-set]");
    if (unitsBtn) {
      setUnits(parseUnits(unitsBtn.dataset.unitsSet));
    }
  });

  doc.addEventListener("change", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLSelectElement)) return;
    if (target.hasAttribute("data-theme-select")) {
      setTheme(parseTheme(target.value));
    } else if (target.hasAttribute("data-units-select")) {
      setUnits(parseUnits(target.value));
    }
  });

  doc.defaultView?.addEventListener("pageshow", (event) => {
    if ((event as PageTransitionEvent).persisted) syncFromStorage();
  });

  // Only load the listing island on pages that actually carry listing cards or a sortable table.
  const hasListingSurface = doc.querySelector('[data-list="builds"], table[data-sortable]') !== null;
  if (!hasListingSurface) return;

  for (const el of doc.querySelectorAll<HTMLElement>('[data-controls="listing"]')) {
    el.hidden = false;
  }

  const loadListing = options.loadListing ?? (() => import("./listing.ts"));
  const scheduleIdle = options.scheduleIdle ?? defaultScheduleIdle;

  let loaded = false;
  const triggerLoad = (pendingTrigger?: EventTarget | null): void => {
    if (loaded) return;
    loaded = true;
    void loadListing()
      .then((island) => {
        island.initListing(doc, pendingTrigger);
      })
      .catch(() => {
        // Leave static listing content intact if the lazy chunk fails to load.
      });
  };

  const onInteract = (event: Event): void => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    if (target.closest('[data-controls="listing"], table[data-sortable]')) {
      doc.removeEventListener("pointerdown", onInteract, true);
      doc.removeEventListener("focusin", onInteract, true);
      doc.removeEventListener("change", onInteract, true);
      doc.removeEventListener("click", onInteract, true);
      triggerLoad(event.type === "click" ? target : null);
    }
  };

  doc.addEventListener("pointerdown", onInteract, true);
  doc.addEventListener("focusin", onInteract, true);
  doc.addEventListener("change", onInteract, true);
  doc.addEventListener("click", onInteract, true);
  scheduleIdle(() => triggerLoad(null));
}
