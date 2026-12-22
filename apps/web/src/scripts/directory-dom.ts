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
import { directoryValue, selectedValue, selection } from "./version-selection.ts";

// The panel's order. Volume leads: it is in the page from the start and never hides, while the other groups arrive with
// the later cards and shrink as choices narrow them, which would move it if they came first.
const PACK_KEYS = ["volume", ...GROUP_KEYS] as const;
type Key = (typeof PACK_KEYS)[number];
type Chosen = Record<Key, readonly string[]> & { type: string };

/** The sorts offered; a link can ask for any key of `SORT`, and the others are offered while one does. */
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
  const chosen = { type: LARGE && !COMBINED ? "" : (query.get("type") ?? "") } as Chosen;
  for (const key of PACK_KEYS) chosen[key] = inOrder(key, (query.get(key) ?? "").split(",").filter(Boolean));
  return { chosen, sort: query.get("sort") ?? "" };
}

const stateOf = (chosen: Chosen, sort: string): State | undefined =>
  // `read`, not `parse`, whose length limit is for links: this one is longer than the link it came from.
  read(
    `?${PACK_KEYS.map((key) => `${key}=${chosen[key].join()}`).join("&")}&sort=${sort}`,
    LARGE && !COMBINED ? "" : chosen.type,
  );

/** How many bags and versions carry each token: one pass gives every pill's count, however many makers there are. */
function tallied(bags: readonly (readonly { tokens: readonly string[] }[])[]) {
  const tally: Record<string, [bags: number, versions: number]> = {};
  for (const versions of bags) {
    const seen = new Set<string>();
    for (const token of versions.flatMap((version) => [...new Set(version.tokens)])) {
      tally[token] ??= [0, 0];
      if (!seen.has(token)) tally[token][0]++;
      seen.add(token);
      tally[token][1]++;
    }
  }
  return tally;
}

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

  const backpacks = LARGE || list.dataset.facetList === "backpacks";
  const packControls = !COMBINED && (LARGE || (backpacks && !panel.hasAttribute("data-combined")));
  const typeField = LARGE && !COMBINED ? null : panel.querySelector<HTMLSelectElement>("#cj-type");
  const types = LARGE && !COMBINED ? [] : (list.dataset.types?.split(" ") ?? []);
  const fragment = LARGE ? "" : types.some((t) => view.location.hash === `#type=${t}`) ? view.location.hash : "";
  const KEYS = packControls ? PACK_KEYS : (["volume", "fabric", "style", "carry"] as const);
  const byId = (names: string[]) => Object.fromEntries(names.map((name) => [makerId(name), name]));
  // A numbered list's makers come with its index. Until then any maker in a link stands.
  let makers: Record<string, string> | null | undefined = backpacks
    ? LARGE && !panel.dataset.makers
      ? undefined
      : byId(JSON.parse(panel.dataset.makers ?? "[]"))
    : null;
  const readLink = () => {
    // Numbered pages read the address again on Back, when the Type it opened with has left the fragment.
    const state = parse(
      view.location.search,
      types,
      COMBINED ? view.location.hash : fragment,
      packControls ? makers : null,
    );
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
  if (plot)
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
    ).observe(plot);
  const later = LARGE ? laterCards(doc) : undefined;
  const mountFit = backpacks && cardFit(doc);
  const rowOf = (el: HTMLElement) => {
    if (mountFit) mountFit(el);
    const inner = [...el.querySelectorAll<HTMLElement>("[data-vol]")];
    const versions = (inner.length > 0 ? inner : [el]).map((part) => ({
      el: part,
      slug: part.dataset.version ?? "",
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
  // False while `rows` lacks the later bags: nothing can be counted until then.
  let counted = !LARGE || !later;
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
  const target = anchor?.closest<HTMLElement>(LARGE ? ".card" : "[data-model]");
  const targetLink = target?.querySelector("a");
  const instead = targetLink && beside(targetLink.textContent ?? "", targetLink.href);
  const showAll = beside("Show all", view.location.pathname);

  let waiting: ReturnType<typeof waitingView> | undefined;
  let drawing = 0;
  /** The rows, hidden or shown and in order, as the controls now ask. */
  const planned = (st: State | undefined, picks?: Map<string, string>, by = sort) => {
    const filter = st && (st.g.length || st.v.length) ? format({ ...st, o: "" }) : "";
    const order = by || (backpacks && filter ? "weight-asc" : "");
    const p = plan(
      rows.map((row) => {
        const m = row.versions.map((version) => !st || passes(st, version.tokens, version.vol));
        const o =
          makers && order === "maker-asc"
            ? makers[row.versions[0]?.tokens[0]?.slice(1) ?? ""]
            : (SORT[order] ?? []).map((name) => row.el.dataset[name]).find(Boolean);
        if (!LARGE && !backpacks) return { m, o: directoryValue(row, m, st, o) };
        const pick = selection(row, m, st)?.[0];
        if (pick && row.table) picks?.set(row.el.dataset.model ?? "", pick[0]);
        return { m, o: selectedValue(pick, order, o) };
      }),
      { g: [], v: [], o: order },
    );
    return { filter, p };
  };
  const toggled = (key: Key, value: string, had = chosen[key].includes(value)): Chosen => ({
    ...chosen,
    [key]: had ? chosen[key].filter((other) => other !== value) : inOrder(key, [...chosen[key], value]),
  });
  /** The bags page `n`, or the page asked for, shows of the choices in the controls, or of `as` and the sort `by`. */
  const wanted = (n?: number, as = chosen, by = sort): HTMLElement[] => {
    const pages = later?.pages;
    if (!pages) return [];
    let { p } = planned(stateOf(as, by), undefined, by);
    const { id } = pages.wanted;
    // The drawing clears the filters to show a bag the address names.
    if (id && rows.some((row, i) => row.el.id === id && p.hide[i]))
      ({ p } = planned(stateOf(empty, by), undefined, by));
    const { visible } = pages.slice(
      rows,
      p.order.filter((i) => !p.hide[i]),
      n,
    );
    // The bag the address names is needed first.
    return visible.flatMap((i) => rows[i]?.el ?? []).sort((a, b) => +(b.id === id) - +(a.id === id));
  };
  /** Shows the list as chosen. */
  const commit = (filling = false): void => {
    if (backpacks) delete doc.documentElement.dataset.hold;
    const st = stateOf(chosen, sort);
    const picks = new Map<string, string>();
    const { filter, p } = planned(st, picks);
    const changed = filter !== markedFilter;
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
        filling,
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
    const visibleModels = new Set<string>();
    const visibleVersions = new Set<string>();
    rows.forEach((row, i) => {
      const hidden = p.hide[i] === true;
      row.el.hidden = hidden;
      if (!hidden && row.el.dataset.model) visibleModels.add(row.el.dataset.model);
      if (!LARGE && row.jump) row.jump.hidden = hidden;
      if (row.table) row.table.hidden = hidden;
      row.versions.forEach((version, j) => {
        const vhide = p.vhide[i]?.[j] === true;
        if (!hidden && !vhide && version.slug) visibleVersions.add(`${row.el.dataset.model}/${version.slug}`);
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
      plot.match = [rows, chosen, label, makers as Record<string, string> | null];
      plot.refresh?.();
    }
    for (const mark of doc.querySelectorAll<SVGElement>(".chart [data-m]")) {
      // A dot needs one matching version. A bar needs one at each end, with endpoints separated by |.
      const groups = mark.dataset.v?.split("|");
      const dim = groups
        ? groups.some((group) => !group.split(" ").some((v) => visibleVersions.has(`${mark.dataset.m}/${v}`)))
        : !visibleModels.has(mark.dataset.m ?? "");
      mark.classList.toggle("dimmed", dim);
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
        const jump = doc.querySelector(`.jump a[href="#${group.id}"]`)?.closest("li");
        if (jump) jump.hidden = group.hidden;
      }
    }
    const part = filter ? `${p.shown} of ` : "";
    const sorted = sort
      ? sorts.find(([value]) => sortValue(value) === sort)
      : packControls && part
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
          `${location.pathname}${st ? format(st) : ""}${fragment && location.hash === fragment ? "" : location.hash}`,
        );
      } catch {
        // Safari refuses a burst of address changes; the list is right and the next change writes the address.
      }
    }
    if (LARGE) {
      waiting?.drawn();
      const rest = later?.rest();
      list.ariaBusy = rest === undefined ? null : "true";
      const mine = ++drawing;
      rest?.then(
        () => mine === drawing && hold(() => commit(true)),
        () => mine === drawing && waiting?.load(),
      );
    }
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
  /** Redraws with the control in use held still: the title, the scale note and the jump links above the panel change
   *  with the list, and so do the panel's own groups. A control scrolled off screen is no longer in use. A numbered
   *  combined list applies a shared Type late, so there the section the address names is held too, unless a page turns. */
  const hold = (
    redraw: () => void,
    used: Element | null = panel.contains(doc.activeElement)
      ? doc.activeElement
      : COMBINED && anchor?.matches("section") && !later?.pages.wanted.push
        ? anchor
        : null,
  ): void => {
    const { top, bottom } = used?.getBoundingClientRect() ?? { top: 0, bottom: 0 };
    redraw();
    if (bottom > 0 && top < view.innerHeight && used?.getClientRects().length)
      view.scrollBy({ top: used.getBoundingClientRect().top - top, behavior: "instant" });
  };
  const draw = (): void =>
    hold(() => {
      commit();
      paint?.();
    });
  const change = (keepTarget = false): void => {
    if (LARGE) later?.pages.reset(keepTarget);
    if (LARGE && waiting?.waits()) hold(() => paint?.());
    else draw();
  };

  if (plot)
    plot.clear = () => {
      chosen = empty;
      clearFields();
      change();
    };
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
  /** Fills the panel: a fieldset of pills per key, then the sort. Returns what brings it up to date. */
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
        legend.textContent = key === "build" ? "Kind of pack" : label(key, key);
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
          // The finger is down: the cards this choice shows first can already be on their way.
          if (LARGE) later?.peek(() => wanted(1, toggled(key, value)));
        });
        pill.addEventListener("click", () => {
          pill.focus();
          const had = chosen[key].includes(value) && !(key === "volume" && typed);
          if (key === "volume") {
            if (typed) chosen = { ...chosen, volume: [] };
            clearFields();
          }
          chosen = toggled(key, value, had);
          if (!typed && (!LARGE || counted) && chosen.volume.length)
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
    const groups = (LARGE && !counted ? (["volume"] as const) : KEYS).map(groupOf);

    const field = doc.createElement("div");
    field.className = "control-field";
    const name = doc.createElement("label");
    name.htmlFor = "cj-sort";
    name.textContent = "Sort";
    const select = doc.createElement("select");
    select.id = "cj-sort";
    for (const [value, text] of sorts) {
      if (value === "fabric-asc" && (!backpacks || !panel.hasAttribute("data-fabrics"))) continue;
      if (
        (value === "price-asc" || value === "gpl-asc") &&
        value !== linked.sort &&
        !(packControls && (value === "gpl-asc" || panel.hasAttribute("data-priced")))
      )
        continue;
      const option = doc.createElement("option");
      option.value = sortValue(value);
      option.textContent = text;
      select.append(option);
    }
    if (LARGE)
      for (const type of ["pointerdown", "keydown"])
        select.addEventListener(type, () => {
          // The menu is open: the first cards of each order come while the reader chooses. One order at a time, so that no
          // press waits for the next.
          [...select.options].forEach(({ value }, i) => {
            setTimeout(() => later?.peek(() => wanted(1, chosen, value)), i * 30);
          });
        });
    select.addEventListener("change", () => {
      sort = select.value;
      change();
    });
    field.append(name, select);
    const reset = doc.createElement("button");
    reset.type = "button";
    reset.textContent = "Reset filters";
    reset.addEventListener("click", () => {
      chosen = empty;
      clearFields();
      change(true);
      (groups.find((group) => group.key === "maker")?.pills.find(({ pill }) => !pill.hidden)?.pill ?? select).focus();
    });
    panel.append(...groups.map(({ box }) => box), field);
    if (packControls) field.append(reset);
    if (LARGE && !counted)
      addGroups = () => {
        stored = rows.flatMap((row) => row.versions.flatMap((version) => version.tokens));
        const added = KEYS.filter((key) => key !== "volume").map(groupOf);
        groups.push(...added);
        volumeBox.after(...added.map(({ box }) => box));
      };

    return () => {
      reset.hidden = !error.textContent && !KEYS.some((key) => chosen[key].length);
      for (const { key, box, pills } of groups) {
        if (LARGE && !counted) {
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
        const tally = LARGE && key !== "volume" ? tallied(active) : undefined;
        const found = pills.map(({ value }): [number, number] =>
          LARGE && tally
            ? (tally[key[0] + value] ?? [0, 0])
            : countIn(
                active,
                key === "volume" ? stateOf({ ...empty, volume: [value] }, "") : { g: [[key[0] + value]], v: [], o: "" },
              ),
        );
        const useful = found.filter(([b]) => b).length > 1 && found.some(([b, v]) => b && (fab ? v : b) < all);
        pills.forEach(({ value, pill }, i) => {
          const pressed = chosen[key].includes(value) && !(key === "volume" && typed);
          const bags = found[i]?.[0] ?? 0;
          pill.textContent = `${key === "maker" ? makers?.[value] : label(key, value)} (${bags})`;
          pill.setAttribute("aria-pressed", String(pressed));
          pill.hidden = !pressed && !(useful && bags);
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
    const reading = target && onScreen(target);
    restore();
    swap(false);
    setOpen(true);
    const waits = LARGE && waiting?.waits();
    if (!waits) commit();
    openButton.focus({ preventScroll: true });
    if (waits) return;
    view.scrollTo({ top, behavior: "instant" });
    if (reading && !target.hidden && !onScreen(target))
      target.scrollIntoView({ block: "nearest", behavior: "instant" });
  });

  clearFields();
  bar.hidden = false;
  bar.dataset.ready = "";
  if (COMBINED && typeField) typeField.value = linked.chosen.type;
  if (!LARGE && linked.chosen.type) {
    // The browser can reach a fragment before the controls load. Keep its position across the first filter.
    hold(() => {
      restore();
      commit();
    }, anchor);
  } else if (stateOf(linked.chosen, linked.sort)) swap(true);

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
      index(entries, found, names) {
        if (!makers) {
          const known = byId(names);
          makers = known;
          for (const { chosen: from } of [linked, { chosen }])
            from.maker = from.maker.filter((id) => Object.hasOwn(known, id));
        }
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
        // The cards on the page have now been given what they are read by.
        const current = rows.splice(0, list.children.length).map(({ el }) => rowOf(el));
        rows.splice(later.pages.offset, 0, ...current);
        counted = true;
        addGroups?.();
        paint?.();
      },
      wanted,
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

  if (backpacks) {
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
