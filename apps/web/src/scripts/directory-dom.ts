/**
 * The directory and backpack listing's filters and sort, and the button that applies a shared link's (ADR-0056). Volume pills reuse the build-time markup; the other groups are built from the rows' data.
 */

import { formatCapacity, formatGrams, formatRange } from "../format.ts";
import { LARGE, laterCards, waitingView } from "./later-off.ts";
import type { State } from "./listing-rules.ts";
import { compare, DOT_R, format, parse, passes, plan, read, SORT, selected, volumeLabel } from "./listing-rules.ts";

const KEYS = ["fabric", "style", "carry", "volume"] as const;
type Key = (typeof KEYS)[number];
type Chosen = Record<Key, readonly string[]>;

const LEGENDS: Readonly<Record<Key, string>> = { fabric: "Fabric", style: "Style", carry: "Carry", volume: "Volume" };

/** The sorts offered; a link can ask for any key of `SORT`, and the others are offered while one does. */
const WEIGHT_ASC = ["weight-asc", "Weight: lightest first"] as const;
const SORTS: readonly (readonly [string, string])[] = [
  ["", "Maker: A to Z"],
  WEIGHT_ASC,
  ["weight-desc", "Weight: heaviest first"],
  ["capacity-asc", "Volume: smallest first"],
  ["capacity-desc", "Volume: largest first"],
  ["price-asc", "Price: lowest first"],
  ["gpl-asc", "Grams per litre: lowest first"],
];
const LINK_SORTS = new Set(["price-asc", "gpl-asc"]);

const NAMES: Readonly<Record<string, string>> = {
  uhmwpe: "UHMWPE",
  ultra: "ULTRA",
  dcf: "DCF",
  ecopak: "EcoPak",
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
  const of = (key: Key) => inOrder(key, (query.get(key) ?? "").split(",").filter(Boolean));
  return {
    chosen: { fabric: of("fabric"), style: of("style"), carry: of("carry"), volume: of("volume") },
    sort: query.get("sort") ?? "",
  };
}

const stateOf = (chosen: Chosen, sort: string): State | undefined =>
  // `read`, not `parse`, whose length limit is for links: this one is longer than the link it came from.
  read(`?${KEYS.map((key) => `${key}=${chosen[key].join()}`).join("&")}&sort=${sort}`);

interface Row {
  el: HTMLElement;
  versions: { el: HTMLElement; slug: string; tokens: string; vol: string }[];
  jump: HTMLElement | null | undefined;
  table: HTMLElement | undefined;
  panes: HTMLElement[];
  dot?: SVGElement | undefined;
  facts?: [HTMLElement, ChildNode[]] | null | undefined;
  /** Which versions showed when the list was last drawn, so the switch moves only when they change. */
  shown: string;
  /** The chart dot drawn full size now. */
  full?: SVGElement | undefined;
}

/** A version's figure for a sort key of the bag (`SORT`): it has its own weight, price and g/L, and its volume. */
const VERSION_KEY: Readonly<Record<string, string>> = {
  weightMax: "weightG",
  capacityL: "vol",
  capacityMax: "vol",
};

/**
 * Wires the directory. A large list's page leaves some cards out (`later-cards.ts`); all that deals with them is under
 * `LARGE`, so the script of a short list is built without it.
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

  const backpacks = list.dataset.facetList === "backpacks";
  const sorts = backpacks ? [WEIGHT_ASC, ...SORTS.filter((option) => option !== WEIGHT_ASC)] : SORTS;
  // A bag's own row by its slug; a version's row (one a filter can select) by bag and version slug.
  const comparison = new Map<string, HTMLElement>();
  if (backpacks) {
    for (const el of doc.querySelectorAll<HTMLElement>(".table-scroll tbody tr[data-model]")) {
      const { model, v } = el.dataset;
      if (model) comparison.set(v ? `${model}/${v}` : model, el);
    }
  }
  const chartMarks = backpacks ? [...doc.querySelectorAll<SVGElement>(".chart [data-m]")] : [];
  const dots = chartMarks.filter((mark) => mark.classList.contains("dot"));
  /** Gives a chart dot the full size or the small one, about its centre. */
  const size = (dot: SVGElement, full: boolean): void => {
    const r = full ? DOT_R.main : DOT_R.other;
    dot.classList.toggle("dot-2", !full);
    if (dot.localName === "circle") dot.setAttribute("r", String(r));
    else
      for (const [at, length] of [
        ["x", "width"],
        ["y", "height"],
      ] as const) {
        const centre = Number(dot.getAttribute(at)) + Number(dot.getAttribute(length)) / 2;
        dot.setAttribute(at, String(Math.round((centre - r) * 10) / 10));
        dot.setAttribute(length, String(2 * r));
      }
  };
  const later = LARGE ? laterCards(doc) : undefined;
  const span = (className: string, text: string): HTMLSpanElement => {
    const el = doc.createElement("span");
    el.className = className;
    el.textContent = text;
    return el;
  };
  /** A `/bags` row's volume and weight ranges over the versions shown, as the page writes a bag's own. */
  const ranges = (shown: Row["versions"], weights: boolean): (Node | string)[] => {
    // The first version with the lowest and with the highest figure, as the page picks a range's ends.
    const ends = (read: (el: HTMLElement) => number): [HTMLElement, HTMLElement] => {
      let [low, high] = [shown[0]?.el as HTMLElement, shown[0]?.el as HTMLElement];
      for (const { el } of shown) {
        if (read(el) < read(low)) low = el;
        if (read(el) > read(high)) high = el;
      }
      return [low, high];
    };
    const both = ([low, high]: [HTMLElement, HTMLElement], text: (el: HTMLElement) => string) =>
      formatRange(text(low), text(high));
    const litres = ends((el) => Number(el.dataset.vol));
    const out: (Node | string)[] = [
      span(
        litres[0] === litres[1] ? "litres" : "litres rng",
        both(litres, (el) => formatCapacity(Number(el.dataset.vol))),
      ),
    ];
    if (weights)
      out.push(
        " · ",
        span(
          "u-m rng",
          both(
            ends((el) => Number(el.dataset.weightG)),
            (el) => formatGrams(Number(el.dataset.weightG)),
          ),
        ),
        span(
          "u-i rng",
          both(
            ends((el) => Number.parseFloat(el.dataset.lb ?? "")),
            (el) => el.dataset.lb ?? "",
          ),
        ),
      );
    return out;
  };
  const rowOf = (el: HTMLElement) => {
    const inner = [...el.querySelectorAll<HTMLElement>("[data-vol]")];
    const versions = (inner.length > 0 ? inner : [el]).map((part) => ({
      el: part,
      slug: part.dataset.version ?? "",
      tokens: part === el ? (el.dataset.t ?? "") : `${el.dataset.t} ${part.dataset.t}`,
      vol: part.dataset.vol ?? "",
    }));
    const model = el.dataset.model;
    const jump = backpacks ? doc.querySelector(`.jump a[href="#${el.id}"]`)?.closest("li") : undefined;
    const table = model ? comparison.get(model) : undefined;
    const panes = [...el.querySelectorAll<HTMLElement>("[data-bp]")];
    const own = model ? dots.filter((dot) => dot.dataset.m === model) : [];
    const facts = el.querySelector<HTMLElement>(".dir-facts");
    return {
      el,
      versions,
      jump,
      table,
      panes,
      // What the bag shows with every version: its full chart dot and, on `/bags`, its ranges.
      dot: own.find((dot) => !dot.classList.contains("dot-2")),
      full: own.find((dot) => !dot.classList.contains("dot-2")),
      facts: facts && [facts, [...facts.childNodes]],
      shown: String(versions.map(() => false)),
    } as Row;
  };
  const rows = [...list.querySelectorAll<HTMLElement>("[data-model]")].map(rowOf);
  // False while `rows` lacks the later bags: nothing can be counted until then.
  let counted = !LARGE || !later;
  const passing = (st: State | undefined): boolean[][] =>
    rows.map((row) => row.versions.map((version) => !st || passes(st, version.tokens, version.vol)));
  const matching = (chosen: Chosen): number => passing(stateOf(chosen, "")).filter((m) => m.includes(true)).length;

  const valid = parse(view.location.search);
  const linked = chosenIn(valid ? format(valid) : "");
  let chosen: Chosen = { fabric: [], style: [], carry: [], volume: [] };
  let sort = "";
  let markedFilter = "";

  const total = count.textContent ?? "";
  const beside = (text: string, href: string): HTMLAnchorElement => {
    const link = doc.createElement("a");
    link.href = href;
    link.textContent = text;
    link.hidden = true;
    count.after(link);
    return link;
  };
  // The bag an address ending in `#bag-…` names, whose own page is linked while the list leaves it out.
  const target = doc
    .getElementById(view.location.hash.slice(1))
    ?.closest<HTMLElement>(LARGE ? ".card" : "[data-model]");
  const targetLink = target?.querySelector("a");
  const instead = targetLink && beside(targetLink.textContent ?? "", targetLink.href);
  const showAll = beside("Show all", view.location.pathname);

  let waiting: ReturnType<typeof waitingView> | undefined;
  /** Shows the list as chosen. */
  const commit = (): void => {
    if (backpacks) delete doc.documentElement.dataset.hold;
    const st = stateOf(chosen, sort);
    const ms = passing(st);
    // A bag with some versions hidden sorts by its selected version's own figures; any other by its own.
    const pick = (m: readonly boolean[], i: number): HTMLElement | undefined => {
      const own = m.includes(false) ? rows[i]?.versions[selected(m)]?.el : undefined;
      return own === rows[i]?.el ? undefined : own;
    };
    const p = plan(
      ms.map((m, i) => {
        const own = pick(m, i);
        return {
          m,
          o: (SORT[sort] ?? [])
            .map((name) =>
              own && name !== "maker" ? own.dataset[VERSION_KEY[name] ?? name] : rows[i]?.el.dataset[name],
            )
            .find(Boolean),
        };
      }),
      st ?? { g: [], v: [], o: "" },
    );
    let pageStatus = "";
    if (LARGE && later?.pages) {
      const pages = later.pages;
      const id = pages.wanted.id;
      if (id && rows.some((row, i) => row.el.id === id && p.hide[i])) {
        chosen = { fabric: [], style: [], carry: [], volume: [] };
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
    const homes = new Map<Element, HTMLElement[]>();
    for (const i of p.order) {
      const el = rows[i]?.el;
      if (el?.parentElement) homes.set(el.parentElement, [...(homes.get(el.parentElement) ?? []), el]);
    }
    for (const [home, els] of homes) if (els.some((el, i) => home.children[i] !== el)) home.append(...els);
    const visibleModels = new Set<string>();
    const visibleVersions = new Set<string>();
    rows.forEach((row, i) => {
      row.el.hidden = p.hide[i] === true;
      if (!row.el.hidden && row.el.dataset.model) visibleModels.add(row.el.dataset.model);
      if (row.jump) row.jump.hidden = row.el.hidden;
      const model = row.el.dataset.model;
      const vhide = p.vhide[i] ?? [];
      row.versions.forEach((version, j) => {
        const hidden = vhide[j] === true;
        if (!row.el.hidden && !hidden && version.slug) visibleVersions.add(`${model}/${version.slug}`);
        if (version.el !== row.el) version.el.hidden = hidden;
      });
      for (const pane of row.panes) pane.hidden = vhide[Number(pane.dataset.bp) - 1] === true;
      const own = row.el.hidden ? undefined : pick(ms[i] ?? [], i);
      const chosenVersion = own ? row.versions.find((version) => version.el === own) : undefined;
      // The switch follows the filter only when the versions it leaves change, so a reader's own pick otherwise stays.
      if (!row.el.hidden && String(vhide) !== row.shown) {
        row.shown = String(vhide);
        const input = (own ?? row.versions[0]?.el)?.querySelector<HTMLInputElement>(":scope > input");
        if (input) input.checked = true;
      }
      if (row.table) {
        const alone = chosenVersion && comparison.get(`${model}/${chosenVersion.slug}`);
        row.table.hidden = row.el.hidden || alone !== undefined;
        for (const version of row.versions) {
          const tr = comparison.get(`${model}/${version.slug}`);
          if (tr) tr.hidden = tr !== alone;
        }
      }
      const full =
        (chosenVersion &&
          dots.find((dot) => dot.dataset.m === model && dot.dataset.v?.split(" ").includes(chosenVersion.slug))) ||
        row.dot;
      if (full && full !== row.full) {
        if (row.full) size(row.full, false);
        size(full, true);
        row.full = full;
      }
      if (row.facts) {
        const [box, whole] = row.facts;
        if (own)
          box.replaceChildren(
            ...ranges(
              row.versions.filter((_, j) => !vhide[j]),
              whole.length > 1,
            ),
          );
        else if (box.firstChild !== whole[0]) {
          box.replaceChildren(...whole);
          // The units may have switched while these were out of the page.
          for (const el of box.querySelectorAll<HTMLElement>("[data-unit][data-i]")) {
            el.dataset.m ??= el.textContent ?? "";
            el.textContent = (doc.documentElement.dataset.units === "imperial" ? el.dataset.i : el.dataset.m) ?? "";
          }
        }
      }
    });
    if (chartMarks.length > 0) {
      for (const mark of chartMarks) {
        // A dot needs one matching version. A bar needs one at each end, with endpoints separated by |.
        const groups = mark.dataset.v?.split("|");
        const dim = groups
          ? groups.some((group) => !group.split(" ").some((v) => visibleVersions.has(`${mark.dataset.m}/${v}`)))
          : !visibleModels.has(mark.dataset.m ?? "");
        mark.classList.toggle("dimmed", dim);
      }
    }
    if (backpacks) {
      const filter = st && (st.g.length > 0 || st.v.length > 0) ? format({ ...st, o: "" }) : "";
      if (filter !== markedFilter) {
        markedFilter = filter;
        const table = doc.querySelector<HTMLTableElement>("#table table");
        if (table) {
          table.toggleAttribute("data-mark-filtered", filter !== "");
          table.dispatchEvent(new view.Event("comparison-filter", { bubbles: true }));
        }
      }
    }
    for (const group of list.querySelectorAll<HTMLElement>("[data-group]")) {
      group.hidden = !group.querySelector("[data-model]:not([hidden])");
      const jump = doc.querySelector(`.jump a[href="#${group.id}"]`)?.closest("li");
      if (jump) jump.hidden = group.hidden;
    }
    const sorted = sorts.find(([value]) => value !== "" && value === sort);
    const part = st && (st.g.length > 0 || st.v.length > 0) ? `${p.shown} of ` : "";
    count.textContent = `${part}${total}${sorted ? ` · ${sorted[1]}` : ""}${LARGE ? pageStatus : ""}`;
    showAll.hidden = ![p.hide, ...p.vhide].some((hidden) => hidden.includes(true));
    if (instead) instead.hidden = target?.hidden !== true;
    if (LARGE && later?.pages) {
      showAll.href = later.pages.address(1);
      waiting?.drawn();
      return;
    }
    const { history, location } = view;
    try {
      history.replaceState(history.state, "", `${location.pathname}${st ? format(st) : ""}${location.hash}`);
    } catch {
      // Safari refuses a burst of address changes; the list is right and the next change writes the address.
    }
    if (LARGE) waiting?.drawn();
  };

  const from = panel.querySelector<HTMLInputElement>("#volume-from");
  const to = panel.querySelector<HTMLInputElement>("#volume-to");
  const error = panel.querySelector<HTMLElement>("#volume-error");
  const volumeBox = panel.querySelector<HTMLFieldSetElement>("[data-volume-group]");
  if (!from || !to || !error || !volumeBox) return;
  let typed = false;
  const message = (text = ""): void => {
    error.textContent = text;
    for (const input of [from, to]) {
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
  const change = (): void => {
    if (LARGE) later?.pages?.reset();
    if (!(LARGE && waiting?.waits())) commit();
    paint?.();
  };

  const applyRange = (): void => {
    if ([from, to].some((input) => input.validity.badInput || !/^(?:\d{1,3})?$/.test(input.value))) {
      message("Use whole numbers from 0 to 999.");
      return;
    }
    if (to.value && Number(from.value) > Number(to.value)) {
      message("From must be no greater than To.");
      return;
    }
    message();
    if (!from.value && !to.value && !typed) return;
    typed = !!(from.value || to.value);
    chosen = { ...chosen, volume: typed ? [`${from.value || 0}-${to.value}`] : [] };
    change();
  };
  for (const input of [from, to]) {
    input.addEventListener("change", applyRange);
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        applyRange();
      }
    });
  }

  let addGroups: (() => void) | undefined;
  /** Fills the panel: a fieldset of pills per key, then the sort. Returns what brings it up to date. */
  const build = (): (() => void) => {
    const groupOf = (key: Key) => {
      const letter = key.charAt(0);
      const stored = rows.flatMap((row) => row.versions.flatMap((version) => version.tokens.split(" ")));
      const values = inOrder(key, [
        ...(key === "volume"
          ? [...panel.querySelectorAll<HTMLElement>("[data-volume]")].map((pill) => pill.dataset.volume ?? "")
          : stored.filter((t) => t.startsWith(letter)).map((t) => t.slice(1))),
        ...(key === "volume" && linked.chosen.volume.length === 1 ? [] : linked.chosen[key]),
      ]);
      const box = key === "volume" ? volumeBox : doc.createElement("fieldset");
      box.className = "control-group";
      if (key !== "volume") {
        const legend = doc.createElement("legend");
        legend.textContent = LEGENDS[key];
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
          if (!typed && (!LARGE || counted))
            chosen = {
              ...chosen,
              volume: chosen.volume.filter((value) => matching({ ...chosen, volume: [value] }) > 0),
            };
          change();
          if (pill.hidden) openButton.focus();
        });
        return { value, pill };
      });
      box.append(...pills.map(({ pill }) => pill));
      return { key, box, pills };
    };
    const groups = (LARGE && !counted ? (["volume"] as const) : KEYS).map(groupOf);

    const field = doc.createElement("div");
    field.className = "control-field";
    const name = doc.createElement("label");
    name.htmlFor = "cj-sort";
    name.textContent = "Sort";
    const select = doc.createElement("select");
    select.id = "cj-sort";
    for (const [value, text] of sorts) {
      if (LINK_SORTS.has(value) && value !== linked.sort) continue;
      // The directory's default order and its explicit maker sort share an option.
      const option = doc.createElement("option");
      option.value = value === "" && (backpacks || linked.sort === "maker-asc") ? "maker-asc" : value;
      option.textContent = text;
      select.append(option);
    }
    select.addEventListener("change", () => {
      sort = select.value;
      change();
    });
    field.append(name, select);
    panel.append(...groups.map(({ box }) => box), field);
    if (LARGE && !counted)
      addGroups = () => {
        const added = KEYS.filter((key) => key !== "volume").map(groupOf);
        groups.unshift(...added);
        volumeBox.before(...added.map(({ box }) => box));
      };

    return () => {
      for (const { key, box, pills } of groups) {
        const all = matching({ ...chosen, [key]: [] });
        const found = pills.map(({ value }) => matching({ ...chosen, [key]: [value] }));
        // A choice that cannot narrow the list is no choice.
        const useful = found.filter((n) => n > 0).length > 1 && found.some((n) => n > 0 && n < all);
        pills.forEach(({ value, pill }, i) => {
          const pressed = chosen[key].includes(value) && !(key === "volume" && typed);
          if (!LARGE || counted) pill.textContent = `${label(key, value)} (${found[i]})`;
          pill.setAttribute("aria-pressed", String(pressed));
          if (LARGE && !counted) return;
          pill.hidden = !pressed && !(useful && found[i] !== 0);
        });
        box.hidden = key !== "volume" && pills.every(({ pill }) => pill.hidden);
      }
      select.value = sort || (backpacks ? "weight-asc" : "");
      if (select.selectedIndex < 0) select.selectedIndex = 0;
    };
  };

  const setOpen = (open: boolean): void => {
    if (open) {
      if (LARGE) later?.count();
      paint ??= build();
      paint();
    }
    panel.hidden = !open;
    openButton.setAttribute("aria-expanded", String(open));
  };
  openButton.addEventListener("click", () => setOpen(panel.hidden !== false));

  const onScreen = (el: Element): boolean => {
    const { top, bottom } = el.getBoundingClientRect();
    return bottom > 0 && top < view.innerHeight;
  };
  const swap = (shared: boolean): void => {
    applyButton.classList.toggle("off", !shared);
    openButton.classList.toggle("off", shared);
  };
  applyButton.addEventListener("click", () => {
    const top = view.scrollY;
    const reading = target && onScreen(target);
    ({ chosen, sort } = linked);
    clearFields();
    if (chosen.volume.length === 1) {
      [from.value = "", to.value = ""] = (chosen.volume[0] ?? "").split("-");
      typed = true;
    }
    swap(false);
    setOpen(true);
    if (LARGE && waiting?.waits()) {
      openButton.focus({ preventScroll: true });
      return;
    }
    commit();
    openButton.focus({ preventScroll: true });
    view.scrollTo({ top, behavior: "instant" });
    if (reading && !target.hidden && !onScreen(target))
      target.scrollIntoView({ block: "nearest", behavior: "instant" });
  });

  clearFields();
  bar.hidden = false;
  bar.dataset.ready = "";
  if (valid) swap(true);

  if (LARGE && later) {
    const draw = (): void => {
      commit();
      paint?.();
    };
    waiting = waitingView(doc, {
      later,
      reload() {
        const st = stateOf(chosen, sort);
        const pages = later.pages;
        if (pages)
          view.location.assign(
            pages.address(pages.wanted.n) + (st ? format(st) : "") + (pages.wanted.id ? `#${pages.wanted.id}` : ""),
          );
      },
      count,
      home: openButton,
      commit: draw,
      current() {
        const wanted = later.pages?.wanted;
        const now = [chosen, sort, from.value, to.value, typed] as const;
        return () => {
          if (later.pages && wanted) later.pages.wanted = wanted;
          [chosen, sort, from.value, to.value, typed] = now;
          message();
          paint?.();
        };
      },
    });
    later.start({
      index(entries, found) {
        found.forEach(([slug, tokens, versions], i) => {
          const el = entries[i];
          if (!el) return;
          rows.push({
            el,
            versions: versions.map(([version, own, vol]) => ({ el, slug: version, tokens: `${tokens} ${own}`, vol })),
            jump: undefined,
            table: comparison.get(slug),
            panes: [],
            shown: String(versions.map(() => false)),
          });
        });
        if (later.pages) {
          const current = rows.splice(0, list.children.length);
          rows.splice(later.pages.offset, 0, ...current);
        }
        counted = true;
        addGroups?.();
        paint?.();
      },
      joined() {
        if (!later.pages)
          rows.forEach((row, i) => {
            rows[i] = rowOf(doc.getElementById(row.el.id) ?? row.el);
          });
        waiting?.joined();
      },
      press: () => waiting?.load(),
    });
    if (later.pages) {
      const update = () => {
        if (!waiting?.waits()) draw();
      };
      swap(false);
      later.pages.start(update, () => {
        const state = parse(view.location.search);
        ({ chosen, sort } = chosenIn(state ? format(state) : ""));
        clearFields();
        update();
      });
    }
  }
}
