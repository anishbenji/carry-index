import { updateComparisonMarks } from "./comparison-marks-dom.ts";
import type { BuildCardData, SortDirection } from "./sort-filter.ts";
import {
  distinctOptions,
  filterAndSortBuilds,
  formatListingStatus,
  matchesBuildFilter,
  parseSortKey,
  sortTableRows,
} from "./sort-filter.ts";

interface CardEntry extends BuildCardData {
  el: HTMLElement;
}

const mountedDocs = new WeakSet<Document>();

function parseOptionalNumber(raw: string | undefined): number | null {
  if (!raw || raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

function populateSelect(select: HTMLSelectElement | null, values: readonly string[]): void {
  if (!select) return;
  const existing = new Set([...select.options].map((opt) => opt.value));
  const fragment = select.ownerDocument.createDocumentFragment();
  for (const value of values) {
    if (existing.has(value)) continue;
    const option = select.ownerDocument.createElement("option");
    option.value = value;
    option.textContent = value;
    fragment.append(option);
  }
  select.append(fragment);
}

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

function tableBodyRows(table: HTMLTableElement): { tbody: HTMLElement | null; rows: HTMLTableRowElement[] } {
  const tbody = table.querySelector<HTMLElement>("tbody");
  if (!tbody) return { tbody: null, rows: [] };
  return { tbody, rows: [...tbody.querySelectorAll<HTMLTableRowElement>(":scope > tr")] };
}

function rowCellAt(row: HTMLTableRowElement, index: number): HTMLElement | undefined {
  const cells = row.querySelectorAll<HTMLElement>(":scope > td, :scope > th");
  return cells[index];
}

/** The units the page shows now. */
const units = (doc: Document): string => doc.documentElement.dataset.units ?? "metric";

function enhanceTable(
  doc: Document,
  table: HTMLTableElement,
  resorts: (() => void)[],
): Map<HTMLTableCellElement, () => void> {
  const triggers = new Map<HTMLTableCellElement, () => void>();
  const { tbody, rows } = tableBodyRows(table);
  if (!tbody) return triggers;

  const headers = [...table.querySelectorAll<HTMLTableCellElement>("thead th")];
  const sortableHeaders = headers
    .map((th, index) => ({ th, index, key: th.dataset.sortKey }))
    .filter((item): item is { th: HTMLTableCellElement; index: number; key: string } => Boolean(item.key));

  if (sortableHeaders.length === 0) return triggers;
  const statusEl = ensureTableStatus(doc, table);

  // `aria-sort` is on the column the table is sorted by (the listing's Weight, at build time) and on no other.
  for (const { th, index } of sortableHeaders) {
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
      indicator.setAttribute("aria-hidden", "true");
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
    const applySort = (direction: SortDirection): void => {
      sortedIn = units(doc);
      const ariaState = direction === "asc" ? "ascending" : "descending";
      for (const other of sortableHeaders) {
        if (other.th === th) other.th.setAttribute("aria-sort", ariaState);
        else other.th.removeAttribute("aria-sort");
      }
      const imperial = doc.documentElement.dataset.units === "imperial";
      const inverse = th.dataset.sortImperial === "inverse" && imperial;
      const metricDirection = inverse ? (direction === "asc" ? "desc" : "asc") : direction;
      const sorted = sortTableRows(
        rows,
        (row) => {
          const cell = rowCellAt(row, index);
          if (!cell) return null;
          return (
            (metricDirection === "desc" ? cell.dataset.sortMax : undefined) ??
            cell.dataset.sortValue ??
            cell.textContent
          );
        },
        metricDirection,
      );
      const fragment = doc.createDocumentFragment();
      for (const row of sorted) fragment.append(row);
      tbody.append(fragment);
      announce(ariaState);
    };
    const sortColumn = (): void => {
      applySort(th.getAttribute("aria-sort") === "ascending" ? "desc" : "asc");
    };
    // Units rule 3: the switch never changes an order. An active column shown the other way round in imperial keeps
    // its rows; its arrow and announcement turn round instead, once per actual change of units.
    resorts.push(() => {
      const state = th.getAttribute("aria-sort");
      const now = units(doc);
      if (th.dataset.sortImperial !== "inverse" || (state !== "ascending" && state !== "descending")) {
        sortedIn = now;
        return;
      }
      if (now === sortedIn) return;
      sortedIn = now;
      const flipped = state === "ascending" ? "descending" : "ascending";
      th.setAttribute("aria-sort", flipped);
      announce(flipped);
    });

    // On the cell, not the button: a click whose press landed on the cell before the island mounted and whose
    // release lands on the new button is dispatched at the cell. A button click bubbles here once.
    th.addEventListener("click", sortColumn);
    triggers.set(th, sortColumn);
  }

  return triggers;
}

/**
 * Enhances listing cards (`[data-list="builds"]`) with sort, maker/fabric filter and build-class chip controls, and enhances every
 * `<table data-sortable>` with keyboard-accessible column sorting.
 */
export function initListing(doc: Document, pendingTrigger?: EventTarget | null): void {
  if (mountedDocs.has(doc)) return;
  mountedDocs.add(doc);

  // `data-ready` says the island is wired, for tests: mounting announces nothing.
  for (const el of doc.querySelectorAll<HTMLElement>('[data-controls="listing"]')) {
    el.hidden = false;
    el.dataset.ready = "";
  }

  const list = doc.querySelector<HTMLElement>('[data-list="builds"]');
  const tables = [...doc.querySelectorAll<HTMLTableElement>("table[data-sortable]")];
  const tableTriggers = new Map<HTMLTableCellElement, () => void>();
  const resorts: (() => void)[] = [];
  for (const table of tables) {
    for (const [th, run] of enhanceTable(doc, table, resorts)) {
      tableTriggers.set(th, run);
    }
    if (!list) {
      const refresh = () => updateComparisonMarks(table);
      table.addEventListener("comparison-filter", refresh);
      // A backpack filter can be what loaded this island.
      if (table.hasAttribute("data-mark-filtered")) refresh();
    }
  }
  // When the units switch, turn round the arrow and announcement of an active column whose direction depends on them;
  // the rows stay where they are (units rule 3).
  const Observer = doc.defaultView?.MutationObserver ?? globalThis.MutationObserver;
  if (resorts.length > 0 && Observer) {
    new Observer(() => {
      for (const resort of resorts) resort();
    }).observe(doc.documentElement, { attributes: true, attributeFilter: ["data-units"] });
  }

  if (list) {
    const cards: CardEntry[] = [...list.querySelectorAll<HTMLElement>("[data-model]")].map((el) => ({
      el,
      model: el.dataset.model ?? "",
      weightGrams: parseOptionalNumber(el.dataset.weightG),
      weightMax: parseOptionalNumber(el.dataset.weightMax),
      capacityLitres: parseOptionalNumber(el.dataset.capacityL),
      capacityMax: parseOptionalNumber(el.dataset.capacityMax),
      maker: (el.dataset.maker ?? "").trim(),
      ...(el.dataset.collab === undefined ? {} : { collab: el.dataset.collab.trim() }),
      fabric: (el.dataset.fabric ?? "").trim(),
      ...(el.dataset.fabricSort === undefined ? {} : { fabricSort: el.dataset.fabricSort }),
      price: parseOptionalNumber(el.dataset.price),
      gramsPerLitre: parseOptionalNumber(el.dataset.gpl),
      buildClass: (el.dataset.class ?? "").trim(),
    }));

    const sortSelect = doc.querySelector<HTMLSelectElement>("[data-sort-select]");
    const makerSelect = doc.querySelector<HTMLSelectElement>("[data-filter-maker]");
    const fabricSelect = doc.querySelector<HTMLSelectElement>("[data-filter-fabric]");
    const resetBtn = doc.querySelector<HTMLButtonElement>("[data-filter-reset]");
    // The build-class chips: toggle buttons (aria-pressed); none pressed shows every class.
    const classChips = [...doc.querySelectorAll<HTMLButtonElement>("[data-filter-class]")];
    const chosenClasses = (): string[] =>
      classChips.filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.dataset.filterClass ?? "");
    const statusEl = doc.querySelector<HTMLElement>("[data-listing-status]");

    const { makers, fabrics } = distinctOptions(cards);
    populateSelect(makerSelect, makers);
    populateSelect(fabricSelect, fabrics);

    const cardBySlug = new Map(cards.map((c) => [c.model, c]));

    // Whether anything was chosen before the island mounted (a select changed, a chip pressed): only then does the
    // first pass say the result. Otherwise it would announce the page as it already is, unprompted.
    const defaultSort = [...(sortSelect?.options ?? [])].find((o) => o.defaultSelected) ?? sortSelect?.options[0];
    let markedFilter = "";
    const apply = (announce = true): void => {
      const sortKey = parseSortKey(sortSelect?.value);
      const filter = {
        maker: makerSelect?.value ?? "",
        fabric: fabricSelect?.value ?? "",
        classes: chosenClasses(),
      };
      const { visible, hidden } = filterAndSortBuilds(cards, filter, sortKey);
      for (const item of visible) item.el.hidden = false;
      for (const item of hidden) item.el.hidden = true;
      // Move cards only when the order changes, and put focus back if a moved card held it: moving a node blurs it,
      // which would drop a keyboard user back to the top of the page.
      const order = [...visible, ...hidden].map((item) => item.el);
      const current = [...list.children].filter((el) => order.includes(el as HTMLElement));
      if (order.some((el, i) => current[i] !== el)) {
        const active = doc.activeElement;
        const fragment = doc.createDocumentFragment();
        fragment.append(...order);
        list.append(fragment);
        if (active instanceof HTMLElement && active !== doc.activeElement && list.contains(active)) {
          active.focus({ preventScroll: true });
        }
      }

      // Cards and rows share the bag key, independent of the currently open version.
      for (const table of tables) {
        const { rows } = tableBodyRows(table);
        for (const row of rows) {
          const slug = row.dataset.model;
          if (slug && cardBySlug.has(slug)) {
            const card = cardBySlug.get(slug);
            if (card) row.hidden = !matchesBuildFilter(card, filter);
            continue;
          }
          if (row.dataset.maker !== undefined || row.dataset.fabric !== undefined) {
            const matches =
              (filter.maker === "" ||
                (row.dataset.maker ?? "").trim() === filter.maker ||
                (row.dataset.collab ?? "").trim() === filter.maker) &&
              (filter.fabric === "" || (row.dataset.fabric ?? "").trim() === filter.fabric) &&
              (filter.classes.length === 0 || filter.classes.includes((row.dataset.class ?? "").trim()));
            row.hidden = !matches;
          }
        }
      }

      const filtering = filter.maker !== "" || filter.fabric !== "" || filter.classes.length > 0;
      if (resetBtn) resetBtn.hidden = !filtering;
      if (filtering || markedFilter) {
        const signature = filtering ? JSON.stringify(filter) : "";
        if (signature !== markedFilter) {
          markedFilter = signature;
          const table = doc.querySelector<HTMLTableElement>("#table table");
          if (table) updateComparisonMarks(table);
        }
      }
      if (statusEl && announce)
        statusEl.textContent = formatListingStatus(visible.length, cards.length, sortKey, "packs");
    };

    const onChange = (): void => apply();
    sortSelect?.addEventListener("change", onChange);
    makerSelect?.addEventListener("change", onChange);
    fabricSelect?.addEventListener("change", onChange);
    const toggleChip = (chip: HTMLButtonElement): void => {
      chip.setAttribute("aria-pressed", String(chip.getAttribute("aria-pressed") !== "true"));
    };
    for (const chip of classChips) {
      chip.addEventListener("click", () => {
        toggleChip(chip);
        apply();
      });
    }
    resetBtn?.addEventListener("click", () => {
      if (makerSelect) makerSelect.value = "";
      if (fabricSelect) fabricSelect.value = "";
      for (const chip of classChips) chip.setAttribute("aria-pressed", "false");
      apply();
      (makerSelect ?? sortSelect)?.focus();
    });

    // Chips clicked before the island finished loading were toggled as they were clicked: apply reads them as they are.
    apply(
      (sortSelect !== null && sortSelect.value !== (defaultSort?.value ?? sortSelect.value)) ||
        (makerSelect?.value ?? "") !== "" ||
        (fabricSelect?.value ?? "") !== "" ||
        chosenClasses().length > 0,
    );
  }

  // If the visitor clicked a sortable table header before the island finished loading, run that sort now.
  if (pendingTrigger instanceof Element) {
    const th = pendingTrigger.closest<HTMLTableCellElement>("th[data-sort-key]");
    if (th) tableTriggers.get(th)?.();
  }
}
