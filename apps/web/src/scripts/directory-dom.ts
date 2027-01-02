import { cardFit } from "./card-fit.ts";
/**
 * The directory and backpack listing's filters and sort, and the button that applies a shared link's (ADR-0056). Volume pills reuse the build-time markup; the other groups are built from the rows' data.
 */
import { COMBINED } from "./combined-off.ts";
import { LARGE, laterCards, waitingView } from "./later-off.ts";
import type { ComparisonTable } from "./listing-dom.ts";
import type { State } from "./listing-rules.ts";
import {
  compare,
  format,
  GROUP_KEYS,
  makerId,
  parse,
  passes,
  plan,
  read,
  SORT,
  sharedScale,
  volumeLabel,
} from "./listing-rules.ts";
import { otherPages, PAGED } from "./other-pages-off.ts";
import { add } from "./verified-asset.ts";
import { bagValue, directoryValue, selectedValue, selection } from "./version-selection.ts";

/** Whether some of the list's bags come after the page. */
const PARTIAL = LARGE || PAGED;

// The filters' order, below Sort. Volume leads: it is in the page from the start and never hides, while the other groups arrive with
// the later cards and shrink as choices narrow them, which would move it if they came first.
const KEYS = ["volume", ...GROUP_KEYS] as const;
type Key = (typeof KEYS)[number];
type Chosen = Record<Key, readonly string[]> & { type: string };

/** The sorts offered. Fabric needs two fabrics; price needs a price, or a link that asks for it. */
const WEIGHT_ASC = ["weight-asc", "Weight: lightest first"] as const;
const SORTS: readonly (readonly [string, string])[] = [
  WEIGHT_ASC,
  ["", "Maker: A to Z"],
  ["weight-desc", "Weight: heaviest first"],
  ["capacity-asc", "Volume: smallest first"],
  ["capacity-desc", "Volume: largest first"],
  ["price-asc", "Price: lowest first"],
  ["fabric-asc", "Fabric: A to Z"],
  ["gpl-asc", "Weight for volume: lightest first"],
];

const NAMES: Readonly<Record<string, string>> = {
  uhmwpe: "UHMWPE",
  ultra: "ULTRA",
  dcf: "DCF",
  ecopak: "ECOPAK",
  "x-pac": "X-Pac",
};

function label(key: Key, value: string): string {
  if (key === "volume") return volumeLabel(value);
  const words = value.replace(/[-_]/g, " ").replace(/^edc\b/, "EDC");
  return (Object.hasOwn(NAMES, value) && NAMES[value]) || words.charAt(0).toUpperCase() + words.slice(1);
}

/** Link values in the order the pills show them. */
const inOrder = (key: Key, values: Iterable<string>): string[] =>
  [...new Set(values)].sort((a, b) =>
    key === "volume" ? Number.parseInt(a, 10) - Number.parseInt(b, 10) : compare(label(key, a), label(key, b)),
  );

/** What a query's valid part chooses, one list per key. */
function chosenIn(search: string): { chosen: Chosen; sort: string } {
  const query = new URLSearchParams(search);
  const chosen = { type: LARGE && !COMBINED ? "" : (query.get("type") ?? "") } as Chosen;
  for (const key of KEYS) chosen[key] = inOrder(key, (query.get(key) ?? "").split(",").filter(Boolean));
  return { chosen, sort: query.get("sort") ?? "" };
}

const stateOf = (chosen: Chosen, sort: string): State | undefined =>
  // `read`, not `parse`, whose length limit is for links: this one is longer than the link it came from.
  read(
    `?${KEYS.map((key) => `${key}=${chosen[key].join()}`).join("&")}&sort=${sort}`,
    LARGE && !COMBINED ? "" : chosen.type,
  );

/**
 * Wires the directory. A large list's page leaves some cards out (`later-cards.ts`); all that deals with them is under
 * `LARGE`, so the script of a short list is built without it. `PAGED` does the same for the numbered pages of `/bags`,
 * which leave out other pages' rows (`other-pages.ts`).
 */
export function initDirectory(doc: Document): void {
  const bar = doc.querySelector<HTMLElement>("[data-facets]");
  const view = doc.defaultView;
  if (!bar) return;
  const list = doc.querySelector<HTMLElement>(".dir, [data-facet-list]");
  const openButton = bar.querySelector<HTMLButtonElement>("[data-facets-open]");
  const applyButton = bar.querySelector<HTMLButtonElement>("[data-facets-apply]");
  const panel = bar.querySelector<HTMLElement>(".facets");
  const count = doc.querySelector<HTMLElement>("[data-count]");
  if (!view || !list || !openButton || !applyButton || !panel || !count) return;

  const backpacks = LARGE || list.dataset.facetList === "backpacks";
  const typeField = LARGE && !COMBINED ? null : panel.querySelector<HTMLSelectElement>("#cj-type");
  const types = LARGE && !COMBINED ? [] : (list.dataset.types?.split(" ") ?? []);
  const fragment = LARGE ? "" : types.some((t) => view.location.hash === `#type=${t}`) ? view.location.hash : "";
  const makers: Record<string, string> = Object.fromEntries(
    (JSON.parse(panel.dataset.makers ?? "[]") as string[]).map((name) => [makerId(name), name]),
  );
  const readLink = () => {
    // The address is read again on Back, when the Type it opened with has left the fragment.
    const state = parse(view.location.search, types, LARGE && !COMBINED ? "" : view.location.hash, makers);
    if (state?.o === "fabric-asc" && !panel.hasAttribute("data-fabrics")) state.o = "";
    return chosenIn(state ? format(state) : "");
  };
  const sorts = backpacks ? SORTS : [SORTS[1] as (typeof SORTS)[number], WEIGHT_ASC, ...SORTS.slice(2)];
  const comparison = new Map(
    backpacks
      ? [...doc.querySelectorAll<HTMLElement>(".table-scroll tbody tr[data-model]")].map(
          (el) => [el.dataset.model ?? "", el] as const,
        )
      : [],
  );
  const plot = doc.querySelector<import("./weight-chart.ts").Plot>("#vplot");
  const nearPlot =
    plot &&
    new IntersectionObserver(
      (entries, o) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          o.disconnect();
          const scripts = (doc.querySelector("[data-plot]") as HTMLTemplateElement).content;
          const first = scripts.firstElementChild as HTMLScriptElement;
          first.onerror = () => doc.head.append(scripts);
          doc.head.append(first);
        }
      },
      { rootMargin: "500px" },
    );
  const later = LARGE ? laterCards(doc) : undefined;
  const mountFit = backpacks && cardFit(doc);
  const rowOf = (el: HTMLElement) => {
    if (mountFit) mountFit(el);
    const inner = [...el.querySelectorAll<HTMLElement>("[data-vol]")];
    // A version is named by its link alone, `#v-<slug>`: on its pane of a card, or in its line of `/bags`.
    const links = el.querySelectorAll<HTMLAnchorElement>(".bp>.more a,[data-vol]>a");
    const versions = (inner.length > 0 ? inner : [el]).map((part, i) => ({
      el: part,
      slug: links[i]?.hash.slice(3) ?? "",
      tokens: (part === el ? (el.dataset.t ?? "") : `${el.dataset.t} ${part.dataset.t}`).split(" "),
      vol: part.dataset.vol ?? "",
    }));
    const model = el.dataset.model;
    const jump = !LARGE && backpacks ? doc.querySelector(`.jump a[href="#${el.id}"]`)?.closest("li") : undefined;
    const table = model ? comparison.get(model) : undefined;
    const panes = [...el.querySelectorAll<HTMLElement>("[data-bp]")];
    return { el, versions, jump, table, panes };
  };
  const rows = [...list.querySelectorAll<HTMLElement>("[data-model]")].map(rowOf);
  const others = PAGED ? otherPages(doc, list, Number.parseInt(count.textContent ?? "", 10)) : undefined;
  // False while `rows` lacks the later bags: nothing can be counted until then.
  let counted = PAGED ? false : !LARGE || !later;
  const countIn = (list: readonly (typeof rows)[number]["versions"][], st: State | undefined): [number, number] => {
    let bags = 0;
    let versions = 0;
    for (const vs of list) {
      const n = vs.filter((v) => !st || passes(st, v.tokens, v.vol)).length;
      if (n > 0) {
        bags++;
        versions += n;
      }
    }
    return [bags, versions];
  };

  const linked = readLink();
  // The directory's default order and its explicit maker sort share an option.
  const sortValue = (value: string) =>
    value === "" && (backpacks || linked.sort === "maker-asc") ? "maker-asc" : value;
  const empty = chosenIn("").chosen;
  let chosen = empty;
  let sort = "";
  let markedFilter = "";

  const note = doc.querySelector<HTMLElement>("[data-scales]");
  const scales = note?.dataset.scales?.split(" ").map(Number);
  const total = count.textContent ?? "";
  const beside = (text: string, href: string): HTMLAnchorElement => {
    const link = doc.createElement("a");
    link.href = href;
    link.textContent = text;
    link.hidden = true;
    count.after(link);
    return link;
  };
  let id = view.location.hash.slice(1);
  try {
    id = decodeURIComponent(id);
  } catch {
    // A malformed escape can still name a literal id.
  }
  const anchor = doc.getElementById(id);
  // The bag an address ending in `#bag-…` names, whose own page is linked while the list leaves it out.
  const named = (from: Element | null) => {
    const target = from?.closest<HTMLElement>(LARGE ? ".card" : "[data-model]");
    const link = target?.querySelector("a");
    return { target, instead: link && beside(link.textContent ?? "", link.href) };
  };
  let { target, instead } = named(anchor);
  const path = view.location.pathname;
  const showAll = beside("Show all", path);

  let waiting: ReturnType<typeof waitingView> | undefined;
  /** Shows the list as chosen. */
  const commit = (): void => {
    if (backpacks) {
      delete doc.documentElement.dataset.hold;
      if (LARGE) delete doc.documentElement.dataset.q;
    }
    const st = stateOf(chosen, sort);
    const filter = st && (st.g.length || st.v.length) ? format({ ...st, o: "" }) : "";
    const changed = filter !== markedFilter;
    const order = sort || (backpacks && filter ? "weight-asc" : "");
    const picks = new Map<string, string>();
    const p = plan(
      rows.map((row) => {
        const m = row.versions.map((version) => !st || passes(st, version.tokens, version.vol));
        const o =
          order === "maker-asc"
            ? makers[row.versions[0]?.tokens[0]?.slice(1) ?? ""]
            : (bagValue(row, order) ?? SORT[order]?.map((name) => row.el.dataset[name]).find(Boolean));
        if (!LARGE && !backpacks) return { m, o: directoryValue(row, m, st, o) };
        const pick = selection(row, m, st)?.[0];
        if (pick && row.table) picks.set(row.el.dataset.model ?? "", pick[0]);
        return { m, o: selectedValue(pick, order, o) };
      }),
      { g: [], v: [], o: order },
    );
    let pageStatus = "";
    if (LARGE && later) {
      const { pages } = later;
      const id = pages.wanted.id;
      if (id && rows.some((row, i) => row.el.id === id && p.hide[i])) {
        chosen = empty;
        clearFields();
        pages.wanted.cleared = true;
        commit();
        return;
      }
      pageStatus = pages.draw(
        rows,
        rowOf,
        p.order.filter((i) => !p.hide[i]),
        st ? format(st) : "",
      );
    }
    if (!LARGE) {
      const homes = new Map<Element, HTMLElement[]>();
      for (const i of p.order) {
        const el = rows[i]?.el;
        const parent = el?.parentElement;
        if (el && parent) {
          let group = homes.get(parent);
          if (!group) {
            group = [];
            homes.set(parent, group);
          }
          group.push(el);
        }
      }
      for (const [home, els] of homes) {
        if (!els.some((el, i) => home.children[i] !== el)) continue;
        // Moving a card can blur the link a keyboard reader was on.
        const active = doc.activeElement;
        home.append(...els);
        if (active instanceof HTMLElement && active !== doc.activeElement && home.contains(active))
          active.focus({ preventScroll: true });
      }
    }
    // Without a filter or a sort, a numbered page has its own rows alone.
    others?.show(!!st);
    rows.forEach((row, i) => {
      const hidden = p.hide[i] === true || (PAGED && !st && !others?.own.has(row.el));
      row.el.hidden = hidden;
      if (!LARGE && row.jump) row.jump.hidden = hidden;
      if (row.table) row.table.hidden = hidden;
      row.versions.forEach((version, j) => {
        const vhide = p.vhide[i]?.[j] === true;
        if (version.el !== row.el) version.el.hidden = vhide;
      });
      for (const pane of row.panes) pane.hidden = p.vhide[i]?.[Number(pane.dataset.bp) - 1] === true;
      const checked = backpacks && !hidden ? row.el.querySelector<HTMLInputElement>(".bsw input:checked") : null;
      if (checked && (changed || checked.closest("label")?.hidden)) {
        const next = row.el.querySelector<HTMLInputElement>(".bsw label:not([hidden]) input");
        if (next && next !== checked) {
          next.checked = true;
          next.dispatchEvent(new view.Event("change", { bubbles: true }));
          const status = row.el.querySelector("[data-bsw-status]");
          if (status) status.textContent = "";
        }
      }
    });
    if (note && scales && scales.length === rows.length) {
      if (!note.textContent && note.dataset.note) note.textContent = note.dataset.note;
      note.hidden = !sharedScale(scales.filter((_, i) => !p.hide[i] && rows[i]?.el.parentElement === list));
    }
    if (plot && changed) {
      plot.match = [rows, chosen, label, makers];
      plot.refresh?.();
    }
    if (backpacks && changed) {
      markedFilter = filter;
      const table = doc.querySelector<ComparisonTable>("#table table");
      if (table) {
        if (filter) table.versionPicks = picks;
        else delete table.versionPicks;
        table.toggleAttribute("data-mark-filtered", filter !== "");
        table.dispatchEvent(new view.Event("comparison-filter", { bubbles: true }));
      }
    }
    if (!LARGE) {
      for (const group of list.querySelectorAll<HTMLElement>("[data-group]")) {
        group.hidden = !group.querySelector("[data-model]:not([hidden])");
        const jump = doc.querySelector(`.jump a[href${PAGED ? "$" : ""}="#${group.id}"]`)?.closest("li");
        if (jump) jump.hidden = group.hidden && (!PAGED || !!st);
      }
    }
    const part = filter ? `${p.shown} of ` : "";
    const sorted = sort
      ? sorts.find(([value]) => sortValue(value) === sort)
      : backpacks && part
        ? WEIGHT_ASC
        : undefined;
    count.textContent = `${part}${total}${sorted ? ` · ${sorted[1]}` : ""}${LARGE ? pageStatus : ""}`;
    showAll.hidden = ![p.hide, ...p.vhide].some((hidden) => hidden.includes(true));
    if (instead) instead.hidden = target?.hidden !== true;
    if (LARGE && later) {
      showAll.href = later.pages.address(1);
    } else if (!LARGE) {
      const { history, location } = view;
      try {
        history.replaceState(
          history.state,
          "",
          `${others ? (st ? others.base : path) : location.pathname}${st ? format(st) : ""}${fragment && location.hash === fragment ? "" : location.hash}`,
        );
      } catch {
        // Safari refuses a burst of address changes; the list is right and the next change writes the address.
      }
    }
    if (LARGE) waiting?.drawn();
  };

  const from = panel.querySelector<HTMLInputElement>("#volume-from");
  const to = panel.querySelector<HTMLInputElement>("#volume-to");
  const error = panel.querySelector<HTMLElement>("#volume-error");
  const volumeBox = panel.querySelector<HTMLFieldSetElement>("[data-volume-group]");
  if (!from || !to || !error || !volumeBox) return;
  const rangeInputs = [from, to];
  let typed = false;
  const message = (text = ""): void => {
    error.textContent = text;
    // Every restored, cleared or undone choice comes through here.
    if (typeField) typeField.value = chosen.type;
    if (text) paint?.();
    for (const input of rangeInputs) {
      if (text) input.setAttribute("aria-invalid", "true");
      else input.removeAttribute("aria-invalid");
    }
  };
  const clearFields = (): void => {
    from.value = to.value = "";
    typed = false;
    message();
  };
  let paint: (() => void) | undefined;
  let above = false;
  /** Redraws with the control in use held still: the title, the scale note and the jump links above the panel change
   *  with the list, and so do the panel's own groups. A control scrolled off screen is no longer in use. A numbered list
   *  applies a shared address's filters late, so there the section at the top of the window is held once the whole list
   *  is above it, or else the one the address names, unless a page turns or a bag is to be shown. */
  const hold = (
    redraw: () => void,
    used: Element | null = panel.contains(doc.activeElement) ? doc.activeElement : null,
  ) => {
    const packs = LARGE && doc.getElementById("packs");
    if (LARGE) above = false;
    if (later && packs && !later.pages.wanted.push && !later.pages.wanted.id) {
      const bottomOf = (el: Element) => el.getBoundingClientRect().bottom;
      above = bottomOf(packs) <= 1;
      if (above) used = [...doc.querySelectorAll("#packs ~ section")].find((el) => bottomOf(el) > 1) ?? null;
      else if (anchor?.matches("section")) used ??= anchor;
    }
    const { top, bottom } = used?.getBoundingClientRect() ?? { top: 0, bottom: 0 };
    redraw();
    // A link in the list can keep the keyboard focus while it is above the window, and losing its box could drop that.
    if (packs && above && !packs.contains(doc.activeElement)) {
      // Chromium counts a card that moves above the window as a layout shift when its old place in the page is where the
      // window now is. A list laid out afresh has no old place. Nothing is painted in between: this is one task.
      packs.style.display = "none";
      packs.getBoundingClientRect();
      packs.style.display = "";
      // "Clear filters" calls `hold` inside `hold`: the outer one need not lay the list out again.
      above = false;
    }
    if (bottom > 0 && top < view.innerHeight && used?.getClientRects().length)
      view.scrollBy({ top: used.getBoundingClientRect().top - top, behavior: "instant" });
  };
  const draw = (used?: Element): void =>
    hold(() => {
      commit();
      paint?.();
    }, used);
  const change = (keepTarget = false, used?: Element): void => {
    if (LARGE) later?.pages.reset(keepTarget);
    if (PAGED && !counted) {
      hold(() => paint?.(), used);
      want();
      return;
    }
    if (LARGE && waiting?.waits()) hold(() => paint?.(), used);
    else draw(used);
  };

  if (plot)
    // The button is in the chart, below the list that grows. WebKit does not make up for that by itself.
    plot.clear = () =>
      hold(() => {
        chosen = empty;
        clearFields();
        change();
      }, doc.getElementById("map"));
  const applyRange = (): void => {
    if (rangeInputs.some((input) => input.validity.badInput || !/^(?:\d{1,3})?$/.test(input.value))) {
      message("Use whole numbers from 0 to 999.");
      return;
    }
    if (to.value && Number(from.value) > Number(to.value)) {
      message("From must be no greater than To.");
      return;
    }
    message();
    if (!from.value && !to.value && !typed) {
      paint?.();
      return;
    }
    typed = !!(from.value || to.value);
    chosen = { ...chosen, volume: typed ? [`${from.value || 0}-${to.value}`] : [] };
    change();
  };
  for (const input of rangeInputs) {
    input.addEventListener("change", applyRange);
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        applyRange();
      }
    });
  }

  let addGroups: (() => void) | undefined;
  /** Fills the panel: the sort, a fieldset of pills per key, then Reset filters. Returns what brings it up to date. */
  const build = (): (() => void) => {
    // Transfer the no-script bookmark targets to the controls as the panel is built.
    if (count.id === "cj-sort") {
      count.removeAttribute("id");
      count.parentElement?.removeAttribute("id");
    }
    let stored = rows.flatMap((row) => row.versions.flatMap((version) => version.tokens));
    const groupOf = (key: Key) => {
      const letter = key.charAt(0);
      const values = inOrder(key, [
        ...(key === "volume"
          ? [...panel.querySelectorAll<HTMLElement>("[data-volume]")].map((pill) => pill.dataset.volume ?? "")
          : stored.filter((t) => t.startsWith(letter)).map((t) => t.slice(1))),
        ...(key === "volume" && linked.chosen.volume.length === 1 ? [] : linked.chosen[key]),
      ]);
      const box = key === "volume" ? volumeBox : doc.createElement("fieldset");
      box.className = "control-group";
      if (backpacks && (key === "maker" || key === "fabric")) box.id = `cj-filter-${key}`;
      if (key !== "volume") {
        const legend = doc.createElement("legend");
        legend.textContent = key === "build" ? "Kind of bag" : label(key, key);
        box.append(legend);
      }
      const pills = values.map((value) => {
        const pill =
          key === "volume"
            ? (box.querySelector<HTMLButtonElement>(`[data-volume="${value}"]`) ?? doc.createElement("button"))
            : doc.createElement("button");
        pill.type = "button";
        // Commit the field's blur inside click, after the pointer has reached its target: repainting on pointerdown
        // could otherwise move the pill before pointerup and lose the click.
        pill.addEventListener("pointerdown", (event) => {
          if (doc.activeElement === from || doc.activeElement === to) event.preventDefault();
        });
        pill.addEventListener("click", () => {
          pill.focus();
          const had = chosen[key].includes(value) && !(key === "volume" && typed);
          if (key === "volume") {
            if (typed) chosen = { ...chosen, volume: [] };
            clearFields();
          }
          chosen = {
            ...chosen,
            [key]: had ? chosen[key].filter((other) => other !== value) : inOrder(key, [...chosen[key], value]),
          };
          if (!typed && (!PARTIAL || counted) && chosen.volume.length)
            chosen = {
              ...chosen,
              volume: chosen.volume.filter(
                (val) =>
                  countIn(
                    rows.map((r) => r.versions),
                    stateOf({ ...chosen, volume: [val] }, ""),
                  )[0] > 0,
              ),
            };
          change();
          if (pill.hidden) openButton.focus();
        });
        return { value, pill };
      });
      box.append(...pills.map(({ pill }) => pill));
      return { key, box, pills };
    };
    const groups = (PARTIAL && !counted ? (["volume"] as const) : KEYS).map(groupOf);

    const field = doc.createElement("div");
    field.className = "control-field";
    add(field, "label", "Sort").htmlFor = "cj-sort";
    const select = add(field, "select");
    select.id = "cj-sort";
    for (const [value, text] of sorts) {
      if (value === "fabric-asc" && !panel.hasAttribute("data-fabrics")) continue;
      if (value === "price-asc" && value !== linked.sort && !panel.hasAttribute("data-priced")) continue;
      add(select, "option", text).value = sortValue(value);
    }
    select.addEventListener("change", () => {
      sort = select.value;
      change();
    });
    const reset = doc.createElement("button");
    reset.type = "button";
    reset.textContent = "Reset filters";
    reset.addEventListener("click", () => {
      // The button goes, so what stays still is the panel's first line on screen, below the filters that come back.
      const line = [...panel.querySelectorAll("legend, label, button")].find(
        (el) => el !== reset && el.getClientRects().length && el.getBoundingClientRect().top >= 0,
      );
      chosen = empty;
      clearFields();
      change(true, line);
      openButton.focus({ preventScroll: true });
      // `listing.css` keeps the button on screen and the page still while the keyboard is on it. The page moves only when
      // what is left of the panel can't hold the button there.
      if (openButton.matches(":focus-visible")) openButton.scrollIntoView({ block: "nearest", behavior: "instant" });
    });
    panel.prepend(field);
    panel.append(...groups.map(({ box }) => box), reset);
    if (PARTIAL && !counted)
      addGroups = () => {
        stored = rows.flatMap((row) => row.versions.flatMap((version) => version.tokens));
        const added = KEYS.filter((key) => key !== "volume").map(groupOf);
        groups.push(...added);
        volumeBox.after(...added.map(({ box }) => box));
      };

    return () => {
      reset.hidden = !error.textContent && !chosen.type && !KEYS.some((key) => chosen[key].length);
      for (const { key, box, pills } of groups) {
        if (PARTIAL && !counted) {
          for (const { value, pill } of pills) {
            pill.setAttribute("aria-pressed", String(chosen[key].includes(value) && !(key === "volume" && typed)));
          }
          continue;
        }
        const base = stateOf({ ...chosen, [key]: [] }, "");
        const active = rows
          .map((row) => row.versions.filter((v) => !base || passes(base, v.tokens, v.vol)))
          .filter((vs) => vs.length);
        // A fabric can narrow the choice within a bag without removing the bag.
        const fab = key === "fabric";
        const all = fab ? active.reduce((n, vs) => n + vs.length, 0) : active.length;
        const found = pills.map(({ value }) =>
          countIn(
            active,
            key === "volume" ? stateOf({ ...empty, volume: [value] }, "") : { g: [[key[0] + value]], v: [], o: "" },
          ),
        );
        const useful = found.filter(([b]) => b).length > 1 && found.some(([b, v]) => b && (fab ? v : b) < all);
        pills.forEach(({ value, pill }, i) => {
          const pressed = chosen[key].includes(value) && !(key === "volume" && typed);
          const bags = found[i]?.[0] ?? 0;
          pill.textContent = `${key === "maker" ? makers[value] : label(key, value)} (${bags})`;
          pill.setAttribute("aria-pressed", String(pressed));
          pill.hidden = !pressed && !(useful && bags);
        });
        box.hidden = key !== "volume" && pills.every(({ pill }) => pill.hidden);
      }
      select.value = sort || (backpacks ? "weight-asc" : "");
      if (select.selectedIndex < 0) select.selectedIndex = 0;
    };
  };

  let wanted = false;
  let again: HTMLAnchorElement | undefined;
  let loading: Promise<void> | undefined;
  /** Gets the other pages' rows, once. What the reader has chosen by then is drawn from all of them. */
  const load = (): Promise<void> => {
    loading ??= loadRows();
    return loading;
  };
  const loadRows = async (): Promise<void> => {
    if (!others) return;
    try {
      await others.load();
    } catch {
      loading = undefined;
      // A shared address asks for the others too, before its choice is in the list's hands.
      const link = readLink();
      const st = stateOf(chosen, sort) ?? stateOf(link.chosen, link.sort);
      if (!st && !wanted && panel.hidden) return;
      again ??= beside("Try again", "");
      again.href = st ? others.base + format(st) : path;
      again.hidden = false;
      count.textContent = `${Number.parseInt(total, 10) - others.own.size} bags didn’t load.`;
      wanted = false;
      sort = "";
      chosen = empty;
      clearFields();
      paint?.();
      return;
    }
    counted = true;
    if (again) again.hidden = true;
    rows.splice(0, rows.length, ...[...list.querySelectorAll<HTMLElement>("[data-model]")].map(rowOf));
    if (!target) ({ target, instead } = named(doc.getElementById(id)));
    hold(() => {
      addGroups?.();
      // After a failed load the list was whole at an address with filters. Before one, the button offers them.
      const link = readLink();
      if (!wanted && applyButton.classList.contains("off") && stateOf(link.chosen, link.sort)) {
        restore(link);
        wanted = true;
      }
      if (wanted) commit();
      else count.textContent = total;
      paint?.();
    });
  };
  const want = (): void => {
    wanted = true;
    if (again) again.hidden = true;
    count.textContent = doc.activeElement?.id === "cj-sort" ? "Sorting…" : "Filtering…";
    void load();
  };

  const setOpen = (open: boolean): void => {
    if (open) {
      if (PAGED) void load();
      paint ??= build();
      paint();
    }
    panel.hidden = !open;
    openButton.setAttribute("aria-expanded", String(open));
  };
  openButton.addEventListener("click", () => {
    setOpen(panel.hidden !== false);
    // Without the panel, a button that was kept on screen goes back to its own place.
    if (openButton.matches(":focus-visible")) openButton.scrollIntoView({ block: "nearest", behavior: "instant" });
  });
  panel.addEventListener("keydown", ({ key }) => {
    if (key !== "Escape") return;
    setOpen(false);
    openButton.focus();
  });

  const onScreen = (el: Element): boolean => {
    const { top, bottom } = el.getBoundingClientRect();
    return bottom > 0 && top < view.innerHeight;
  };
  const swap = (shared: boolean): void => {
    applyButton.classList.toggle("off", !shared);
    openButton.classList.toggle("off", shared);
  };
  typeField?.addEventListener("change", () => {
    chosen = { ...chosen, type: typeField.value };
    change();
  });
  const restore = (link = linked) => {
    ({ chosen, sort } = link);
    clearFields();
    if (chosen.volume.length === 1) {
      [from.value = "", to.value = ""] = (chosen.volume[0] ?? "").split("-");
      typed = true;
    }
  };
  applyButton.addEventListener("click", () => {
    const top = view.scrollY;
    const reading = target && onScreen(target) ? target : undefined;
    restore();
    swap(false);
    setOpen(true);
    const waits = PAGED ? !counted : LARGE && waiting?.waits();
    if (PAGED && waits) want();
    if (!waits) commit();
    openButton.focus({ preventScroll: true });
    if (waits) return;
    view.scrollTo({ top, behavior: "instant" });
    if (reading && !reading.hidden && !onScreen(reading))
      reading.scrollIntoView({ block: "nearest", behavior: "instant" });
  });

  // Back and Forward change the address under a list that is already drawn. A type link leaves the choice as it is.
  if (!LARGE)
    view.addEventListener("popstate", () => {
      const link = readLink();
      const next = stateOf(link.chosen, link.sort);
      const now = stateOf(chosen, sort);
      const same = (now ? format(now) : "") === (next ? format(next) : "");
      if (!applyButton.classList.contains("off") || (same && again?.hidden !== false)) return;
      restore(link);
      if (PAGED && !counted && next) want();
      else {
        wanted = false;
        if (again) again.hidden = true;
        commit();
      }
      paint?.();
    });

  clearFields();
  bar.hidden = false;
  const shared = !!stateOf(linked.chosen, linked.sort);
  if (!PAGED || !shared) bar.dataset.ready = "";
  if (COMBINED && typeField) typeField.value = linked.chosen.type;
  if (!LARGE && linked.chosen.type) {
    // The browser can reach a fragment before the controls load. Keep its position across the first filter.
    hold(() => {
      restore();
      commit();
    }, anchor);
  } else if (shared) swap(true);
  if (others) {
    // On the way to the panel: the pointer over its button, a finger on it, or the keyboard.
    for (const type of ["pointerover", "focusin"]) bar.addEventListener(type, load);
    if (shared)
      void load().then(() => {
        const [visit] = view.performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
        if (!counted) swap(false);
        // The browser looks again for what the address names, which can be among the rows that came. A list that already
        // shows, or a reader who comes back to their place, stays where it is.
        else if (id && visit?.type === "navigate" && view.getComputedStyle(list).visibility === "hidden")
          view.location.replace(view.location.href);
        bar.dataset.ready = "";
      });
    else if (anchor?.matches(".jump li")) {
      const to = anchor.querySelector("a");
      if (to) view.location.replace(to.href);
    } else if (!anchor && id.startsWith("bag-"))
      void others.find(id).then(
        (page) => page && view.location.replace(page + view.location.hash),
        () => {},
      );
  }

  if (LARGE && later) {
    waiting = waitingView(
      doc,
      later,
      count,
      openButton,
      () => {
        const st = stateOf(chosen, sort);
        const { address, wanted } = later.pages;
        view.location.assign(address(wanted.n) + (st ? format(st) : "") + (wanted.id ? `#${wanted.id}` : ""));
      },
      () => {
        const { wanted } = later.pages;
        const now = [chosen, sort, from.value, to.value, typed] as const;
        return () => {
          later.pages.wanted = wanted;
          [chosen, sort, from.value, to.value, typed] = now;
          message();
          paint?.();
        };
      },
      draw,
    );
    later.start({
      index(entries, found) {
        found.forEach(([, tokens, versions], i) => {
          const el = entries[i];
          if (!el) return;
          rows.push({
            el,
            versions: versions.map(([version, own, vol]) => ({
              el,
              slug: version,
              tokens: `${tokens} ${own}`.split(" "),
              vol,
            })),
            jump: undefined,
            table: undefined,
            panes: [],
          });
        });
        const current = rows.splice(0, list.children.length);
        rows.splice(later.pages.offset, 0, ...current);
        counted = true;
        addGroups?.();
        paint?.();
      },
      press: () => waiting?.load(),
    });
    const update = () => {
      if (!waiting?.waits()) draw();
    };
    swap(false);
    later.pages.start(update, () => {
      restore(readLink());
      update();
    });
  }
  if (plot) {
    // Drawn before a shared choice that waits for cards, the chart would be drawn twice and its key would move.
    if (LARGE && COMBINED && later?.waiting && stateOf(chosen, sort))
      void later.need().then(() => nearPlot?.observe(plot));
    else nearPlot?.observe(plot);
  }

  if (backpacks) {
    // A list on one page has applied the address's Type by now, and a Type the list doesn't have brings nothing more.
    if (!LARGE || !linked.chosen.type) delete doc.documentElement.dataset.q;
    // Old bookmarks can arrive before the panel and its fields exist. Leave shared choices pending until Apply.
    const followField = () => {
      const id = view.location.hash.slice(1);
      if (id !== "cj-filter-maker" && id !== "cj-filter-fabric" && id !== "cj-sort") return;
      let targetEl: Element = applyButton;
      if (!openButton.classList.contains("off")) {
        setOpen(true);
        const field = doc.getElementById(id);
        targetEl = field && !field.hidden ? field : openButton;
      }
      targetEl.scrollIntoView();
    };
    followField();
    view.addEventListener("hashchange", followField);
  }
}
