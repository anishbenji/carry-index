import { metricNums, updateComparisonMarks } from "./comparison-marks-dom.ts";
import type { SortDirection } from "./sort-filter.ts";
import { sortTableRows } from "./sort-filter.ts";

const mountedDocs = new WeakSet<Document>();

/**
 * The table's own status line, which says each sort: the page's `[data-table-status]` (the listing renders one after
 * its table's scroll box, so it is in the page before anything is written to it), or a hidden one made after the
 * table's scroll box (or the table itself). Never the filter bar's status, which may be far above the table and holds
 * the card count.
 */
function ensureTableStatus(doc: Document, table: HTMLTableElement): HTMLElement {
  const existing = doc.querySelector<HTMLElement>("[data-table-status]");
  if (existing) return existing;
  const status = doc.createElement("p");
  status.className = "sr-only";
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  status.dataset.tableStatus = "";
  (table.closest(".table-scroll, .table-wrap") ?? table).after(status);
  return status;
}

/** The units the page shows now. */
const units = (doc: Document): string => doc.documentElement.dataset.units ?? "metric";

export type ComparisonTable = HTMLTableElement & { versionPicks?: Map<string, string> };

function enhanceTable(
  doc: Document,
  table: ComparisonTable,
  resorts: (() => void)[],
  triggers: Map<HTMLTableCellElement, () => void>,
) {
  const tbody = table.querySelector("tbody");
  if (!tbody) return;
  const rows = [...tbody.children] as HTMLTableRowElement[];
  const headers = [...table.querySelectorAll<HTMLTableCellElement>("thead th")];
  const sortable = headers.filter((th) => th.dataset.sortKey);
  if (!sortable.length) return;
  const statusEl = ensureTableStatus(doc, table);

  let reapply: (() => void) | undefined;
  for (const th of sortable) {
    const index = headers.indexOf(th);
    let button = th.querySelector<HTMLButtonElement>("button");
    // `data-sort-label` names a header whose text has a part per unit system (v29's g/L and L/lb).
    const label = (th.dataset.sortLabel ?? button?.textContent ?? th.textContent ?? "").trim();
    if (!button) {
      button = doc.createElement("button");
      button.type = "button";
      button.className = "sort-btn";
      // Move the header's own content into the button, so markup such as unit spans survives.
      button.append(...th.childNodes);
      const indicator = doc.createElement("span");
      indicator.className = "sort-ind";
      indicator.ariaHidden = "true";
      button.append(indicator);
      th.append(button);
    }

    // The units the column's arrow was last set in.
    let sortedIn = units(doc);
    const announce = (ariaState: "ascending" | "descending"): void => {
      if (th.dataset.sortImperialLabel) {
        const measure = units(doc) === "imperial" ? th.dataset.sortImperialLabel : label;
        statusEl.textContent = `${measure}, ${ariaState === "ascending" ? "lowest first" : "highest first"}.`;
      } else {
        statusEl.textContent = `Sorted by ${label}, ${ariaState}.`;
      }
    };
    // Sorts by the column's data-sort-value in the direction shown. A column marked data-sort-imperial="inverse"
    // (grams per litre, shown as litres per pound in imperial) sorts its values the other way round in imperial.
    const applySort = (direction: SortDirection, silent = false): void => {
      sortedIn = units(doc);
      const ariaState = direction === "asc" ? "ascending" : "descending";
      for (const other of sortable) {
        if (other === th) other.setAttribute("aria-sort", ariaState);
        else other.removeAttribute("aria-sort");
      }
      const imperial = sortedIn === "imperial";
      const inverse = th.dataset.sortImperial === "inverse" && imperial;
      const metricDirection = inverse ? (direction === "asc" ? "desc" : "asc") : direction;
      const sorted = sortTableRows(
        rows,
        (row) => {
          const cell = row.children[index] as HTMLElement | undefined;
          if (!cell) return null;
          const desc = metricDirection === "desc";
          const val = (desc ? cell.dataset.sortMax : undefined) ?? cell.dataset.sortValue;
          if (val !== undefined || !cell.classList.contains("num")) return val ?? cell.textContent;
          const nums = metricNums(cell);
          return (desc ? nums.at(-1) : nums[0]) ?? "";
        },
        metricDirection,
      );
      tbody.append(...sorted);
      if (!silent) announce(ariaState);
      reapply = repeat;
    };
    const repeat = () => applySort(th.getAttribute("aria-sort") === "ascending" ? "asc" : "desc", true);
    if (th.hasAttribute("aria-sort")) reapply = repeat;
    const sortColumn = (): void => {
      applySort(th.getAttribute("aria-sort") === "ascending" ? "desc" : "asc");
    };
    // Units rule 3: the switch never changes an order. An active column shown the other way round in imperial keeps
    // its rows; its arrow and announcement turn round instead, once per actual change of units.
    resorts.push(() => {
      const state = th.getAttribute("aria-sort");
      const now = units(doc);
      if (
        th.dataset.sortImperial === "inverse" &&
        (state === "ascending" || state === "descending") &&
        now !== sortedIn
      ) {
        const flipped = state === "ascending" ? "descending" : "ascending";
        th.setAttribute("aria-sort", flipped);
        announce(flipped);
      }
      sortedIn = now;
    });

    // On the cell, not the button: a click whose press landed on the cell before the island mounted and whose
    // release lands on the new button is dispatched at the cell. A button click bubbles here once.
    th.addEventListener("click", sortColumn);
    triggers.set(th, sortColumn);
  }

  const originals = new Map<HTMLTableRowElement, HTMLTableRowElement>();
  return () => {
    if (!table.versionPicks && !originals.size) return;
    const templates = doc.querySelector<HTMLTemplateElement>("template[data-vrows]")?.content;
    const focused = doc.activeElement?.closest("tr");
    for (const row of rows) {
      const model = row.dataset.model ?? "";
      const pick = table.versionPicks?.get(model);
      const original = originals.get(row);
      const source = pick
        ? templates?.querySelector<HTMLTableRowElement>(`tr[data-model="${model}"][data-version="${pick}"]`)
        : original;
      if (!source) continue;
      if (!original) {
        const saved = row.cloneNode(false) as HTMLTableRowElement;
        saved.append(...row.childNodes);
        originals.set(row, saved);
      }
      const copy = pick ? source.cloneNode(true) : source;
      row.replaceChildren(...copy.childNodes);
      row.dataset.c = source.dataset.c ?? "";
      if (!pick) originals.delete(row);
      // Detached originals missed unit changes, and template cells always start metric.
      for (const el of row.querySelectorAll<HTMLElement>("[data-unit]")) {
        el.dataset.m ??= el.textContent ?? "";
        el.textContent = units(doc) === "imperial" ? (el.dataset.i ?? "") : el.dataset.m;
      }
    }
    // A filter can arrive before the unit observer turns the rate arrow around.
    for (const resort of resorts) resort();
    reapply?.();
    if (focused && tbody.contains(focused)) focused.querySelector("a")?.focus({ preventScroll: true });
  };
}

/** Enhances every sortable table with keyboard-accessible column sorting. */
export function initListing(doc: Document, pendingTrigger?: EventTarget | null): void {
  if (mountedDocs.has(doc)) return;
  mountedDocs.add(doc);

  // `data-ready` says the island is wired, for tests: mounting announces nothing.
  for (const el of doc.querySelectorAll<HTMLElement>('[data-controls="listing"]')) {
    el.hidden = false;
    el.dataset.ready = "";
  }

  const tables = [...doc.querySelectorAll<HTMLTableElement>("table[data-sortable]")];
  const tableTriggers = new Map<HTMLTableCellElement, () => void>();
  const resorts: (() => void)[] = [];
  for (const table of tables) {
    const swap = enhanceTable(doc, table, resorts, tableTriggers);

    const refresh = () => {
      swap?.();
      updateComparisonMarks(table);
    };
    table.addEventListener("comparison-filter", refresh);
    // A backpack filter can be what loaded this island.
    if (table.hasAttribute("data-mark-filtered")) refresh();
  }
  // When the units switch, turn round the arrow and announcement of an active column whose direction depends on them;
  // the rows stay where they are (units rule 3).
  const Observer = doc.defaultView?.MutationObserver ?? globalThis.MutationObserver;
  if (resorts.length > 0 && Observer) {
    new Observer(() => {
      for (const resort of resorts) resort();
    }).observe(doc.documentElement, { attributes: true, attributeFilter: ["data-units"] });
  }

  // If the visitor clicked a sortable table header before the island finished loading, run that sort now.
  if (pendingTrigger instanceof Element) {
    const th = pendingTrigger.closest<HTMLTableCellElement>("th[data-sort-key]");
    if (th) tableTriggers.get(th)?.();
  }
}
