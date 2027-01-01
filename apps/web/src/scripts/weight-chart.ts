import type { WeightChart } from "@cj/schema";
import { comparison } from "../weight/compare.ts";
import type { Labels, Shape } from "../weight/draw.ts";
import { clamp, draw, measureName, records } from "../weight/draw.ts";
import type { BagRecord, ScreenBag } from "../weight/place.ts";
import { length } from "../weight/place.ts";
import type { Card } from "../weight/popup.ts";
import type { Bar } from "../weight/zoom.ts";
import { apart, zoomable } from "../weight/zoom.ts";
import type { GROUP_KEYS } from "./listing-rules.ts";
import { verifiedText } from "./verified-asset.ts";

/** How long after the last movement names are placed again. */
const PAUSE = 110;
/** The chart's widths, in px, whose names come with its data. */
const SAVED = [348, 1082];

type GroupKey = "volume" | (typeof GROUP_KEYS)[number];

export interface Plot extends HTMLElement {
  /** The list's rows and choices, with what names a choice: the chart names them, as the list's script is near its limit. */
  match?: [
    rows: readonly { el: HTMLElement }[],
    chosen: { type: string } & Record<GroupKey, readonly string[]>,
    label: (key: GroupKey, value: string) => string,
    makers: Record<string, string> | null,
  ];
  refresh?: () => void;
  clear?: () => void;
}

/** The bags the filters leave, or null without a filter, and the filters' names. */
function matched({ match }: Plot): [Set<string> | null, string] {
  if (!match) return [null, ""];
  const [rows, { type, ...chosen }, label, makers] = match;
  const names = (Object.keys(chosen) as GroupKey[]).flatMap((key) =>
    chosen[key].map((value) => (key === "maker" ? makers?.[value] : label(key, value))),
  );
  if (type) names.unshift(document.querySelector<HTMLSelectElement>("#cj-type")?.selectedOptions[0]?.text);
  const active = names.length ? new Set(rows.filter(({ el }) => !el.hidden).map(({ el }) => el.id.slice(4))) : null;
  return [active, names.join(" · ")];
}

function makeShape([tag, attrs, children]: Shape): SVGElement {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  if (typeof children === "string") node.textContent = children;
  else if (children) node.append(...children.map(makeShape));
  return node;
}
/** Safari on a sharp screen lays the chart out a pixel narrower, where the same names fit. */
const saving = (w: number) => (SAVED.includes(w + 1) ? w + 1 : w);
/** Whether the code that places names is here. Without it the chart still draws, unnamed, and the next view asks again. */
const naming = () =>
  import("../weight/names.ts").then(
    () => true,
    () => false,
  );
/** The seal validates the schema. Integrity binds the response to those exact bytes. */
async function read(url?: string, integrity?: string) {
  if (!url || !integrity) throw Error();
  return JSON.parse(await verifiedText({ url, integrity }, AbortSignal.timeout(12000)));
}
async function load(root: Plot) {
  const { json, integrity, details, seal } = root.dataset;
  const svg = root.querySelector("svg.chart") as SVGSVGElement;
  const settings = document.documentElement.dataset;
  const imperial = () => settings.units === "imperial";
  // The data has the names at two widths in grams. Any other first view places them, so their code comes with the data.
  if (imperial() || !SAVED.includes(saving(svg.clientWidth))) void naming();
  const data: WeightChart = await read(json, integrity);
  const bags = records(data.models),
    { scale } = data,
    { fabrics, light, night } = scale;
  const ui = root.querySelector(".plot-controls") as HTMLElement;
  const axes = root.querySelector(".touch-axes") as Element;
  const [row, pick, held, out, said] = ui.children as unknown as [
    HTMLElement,
    HTMLSelectElement,
    HTMLElement,
    HTMLOutputElement,
    HTMLElement,
  ];
  const [title, clear] = row.children as unknown as [HTMLElement, HTMLButtonElement];
  const hint = out.textContent;
  const bar = ui.nextElementSibling as HTMLElement;
  const picture = root.querySelector("picture");

  let chosen = -1,
    hover = -1,
    // The bag the last tap chose, until the marks are drawn again.
    tapped = -1,
    serial = 0,
    timer = 0,
    screen: ScreenBag[] = [],
    labels: Labels = [],
    listed: BagRecord[] = [],
    // Where the reader last pointed.
    last: MouseEvent | undefined,
    card: Card | undefined,
    loading = false;
  const cache = new Map<string, Labels>([
    [`${SAVED[0]}:false`, data.phone],
    [`${SAVED[1]}:false`, data.wide],
  ]);
  const systemDark = matchMedia("(prefers-color-scheme: dark)");
  const about = (i: number) => {
    const b = bags[i];
    return b
      ? `${b.fullName} · ${b.volume ?? `${b.minL}${b.minL === b.maxL ? "" : `–${b.maxL}`} L`} · ${[...new Set(b.builds.map((d) => `${d.name ?? fabrics[d.fabricIdx]} ${imperial() ? d.imperial : `${d.grams} g`}`.trim()))].join(" / ")}`
      : "";
  };
  const { picks, toggle, write } = comparison(held, pick, about, () => {
    const top = svg.getBoundingClientRect().top;
    select(-1);
    write();
    // The list grows above the chart, which stays where the reader has it. Measured again here, as some browsers have
    // already put it back.
    scrollBy(0, svg.getBoundingClientRect().top - top);
    said.textContent = `Bags compared: ${picks.size}`;
    void render();
  });
  /**
   * The popup's code and details come when the graph is first used. Until they do, or if they never do, the line shows
   * the bag's facts, and the next use asks again.
   */
  const prepare = async () => {
    void naming();
    if (loading) return;
    loading = true;
    try {
      const [facts, { popup }] = await Promise.all([read(details, seal), import("../weight/popup.ts")]);
      card = popup(bags, scale, facts, picks, () => [screen, last], select, highlight);
      // Not `highlight`, which moves marks: this can come in the middle of a tap.
      card.show(hover < 0 ? chosen : hover, hover < 0);
    } catch {
      loading = false;
    }
  };
  const highlight = (i: number) => {
    hover = i;
    const id = i < 0 ? chosen : i;
    for (const g of svg.querySelectorAll(".hot")) g.classList.remove("hot");
    svg.classList.toggle("active", picks.size > 0);
    for (const j of new Set([...picks, id])) {
      const g = svg.querySelector(`[data-point="${j}"]`);
      if (!g) continue;
      svg.classList.add("active");
      g.classList.add("hot");
      g.parentNode?.append(g);
    }
    out.classList.toggle("pinned", id >= 0);
    const text = about(id) || (picks.size ? "" : hint);
    // New text here makes the browser restyle the whole page, even when it says the same.
    if (out.textContent !== text) out.textContent = text;
    compare.ariaDisabled = String(chosen < 0);
    compare.textContent = picks.has(chosen) ? "Remove" : "Add to compare";
    fit.ariaDisabled = String(!these().length);
    card?.show(id, i < 0);
  };
  /** Shows the bag under the mouse. The popup waits first: a pointer on its way into it crosses other bags. */
  const over = (i: number) => (card ? card.over(i) : i !== hover && highlight(i));
  const select = (i: number) => {
    if (i >= 0) {
      // Where the page and the chart stand, for a popup that comes later. The next touch writes 1 over it (boot.ts).
      settings.t = String([svg.getBoundingClientRect().top, scrollY]);
      void prepare();
    }
    chosen = i;
    pick.value = String(i);
    // A compared bag the filters leave out is on the chart but not in the picker.
    if (pick.selectedIndex < 0) pick.value = "-1";
    highlight(-1);
  };
  const find = (i: number) => {
    last = undefined;
    select(i);
    const bag = bags[i];
    if (bag && !screen.some((s) => s.bag === bag)) zoom.show([bag], true);
  };
  pick.onfocus = svg.onpointerenter = prepare;
  // A filter names other bags, so the code comes while the reader chooses one.
  document.querySelector("[data-facets-open]")?.addEventListener("click", naming);
  pick.onchange = () => find(+pick.value);
  // Some platforms open the native menu on Down without committing a change.
  // Plain arrows preview each bag. Alt+Down and Space still open the menu.
  pick.onkeydown = (event) => {
    const delta = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!delta || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    const next = pick.options[pick.selectedIndex + delta];
    if (next) find(+next.value);
  };
  clear.onclick = () => {
    root.clear?.();
    pick.focus({ preventScroll: true });
  };
  const render = async (moving?: true) => {
    const n = ++serial,
      w = svg.clientWidth,
      h = svg.clientHeight;
    if (w <= 60 || !h || matchMedia("print").matches) return;
    clearTimeout(timer);
    svg.ariaBusy = "true";
    const pinch = !!svg.style.scale;
    const dark = settings.theme ? settings.theme === "dark" : systemDark.matches;
    const [active] = matched(root);
    // A held bag stays on the chart whatever the filters leave.
    if (active) for (const i of picks) active.add(bags[i]?.slug ?? "");
    const key = !active && !picks.size && !zoom.on() && `${saving(w)}:${imperial()}`;
    const saved = moving ? labels : key ? cache.get(key) : undefined;
    // A moving chart keeps its names, and needs the code once it stops.
    if (moving) void naming();
    // On a slow connection a view doesn't wait for it, and keeps the names it can. The first has its picture meanwhile.
    const placed =
      saved ??
      (await Promise.race([
        naming(),
        new Promise<undefined>((resolve) => setTimeout(resolve, screen.length ? PAUSE : 4000)),
      ]));
    if (n !== serial) return;
    const late = placed === undefined;
    const result = await draw(
      bags,
      w,
      h,
      active,
      imperial(),
      dark,
      () => new Promise((resolve) => setTimeout(() => n === serial && resolve())),
      saved ?? (placed ? undefined : late ? labels.filter(([i]) => !active || active.has(bags[i]?.slug ?? "")) : []),
      scale,
      zoom.view,
      picks,
      pinch,
    );
    if (n !== serial) return;
    const shapes = result.shapes.map(makeShape);
    if (pinch) return axes.replaceChildren(...shapes);
    axes.replaceChildren();
    screen = result.screen;
    tapped = -1;
    labels = result.packed;
    if (key && !moving && placed) cache.set(key, labels);
    svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    svg.replaceChildren(...shapes);
    if (moving) {
      highlight(hover);
      timer = window.setTimeout(render, PAUSE);
      return;
    }
    // Optional Archivo can leave a wider system face on the first visit. Fit only
    // overflowing runs to their reserved width, reading all metrics before writing.
    const overflowing: [SVGTextElement, number][] = [];
    for (const label of svg.querySelectorAll("text")) {
      const max = label.closest("[data-point],[transform]") ? measureName(label.textContent ?? "") : 36;
      if (label.getComputedTextLength() > max) overflowing.push([label, max]);
    }
    for (const [label, max] of overflowing) {
      label.setAttribute("lengthAdjust", "spacingAndGlyphs");
      label.setAttribute("textLength", String(max));
    }
    picture?.remove();
    root.querySelectorAll<HTMLElement>("small span").forEach((e, i) => {
      e.hidden = !bags.some((b) => (!active || active.has(b.slug)) && b.builds.some((d) => d.fabricIdx === i));
      e.style.setProperty("--ink", (dark ? night : light)[i] ?? "");
    });
    highlight(hover);
    svg.ariaBusy = String(late);
    if (late)
      void naming().then((here) => {
        if (n !== serial) return;
        if (here) void render();
        else svg.ariaBusy = "false";
      });
    if (timer) said.textContent = result.seen;
    timer = 0;
  };
  const zoom = zoomable(svg, bar, scale, () => card?.box ?? out, render);
  const [, , , fit, compare] = bar.children as unknown as Bar;
  ui.inert = bar.inert = false;
  /** The bags "Zoom to these" shows: the compared ones, or what the filters leave, or the chosen one. */
  const these = () =>
    picks.size
      ? bags.filter((b) => picks.has(b.idx))
      : listed.length < bags.length
        ? listed
        : bags.filter((b) => b.idx === chosen);
  fit.onclick = () => zoom.show(these());
  compare.onclick = () => {
    if (chosen < 0 || toggle(chosen)) return;
    out.textContent = "Remove a bag to compare another.";
  };
  root.refresh = () => {
    const [active, text] = matched(root);
    const options = bags
      .filter((b) => !active || active.has(b.slug))
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
    listed = options;
    pick.replaceChildren(
      new Option(`Find a bag (${options.length})`, "-1"),
      ...options.map((b) => new Option(b.fullName, String(b.idx))),
    );
    title.textContent = `${text || "All bags"} · ${options.length} of ${bags.length}`;
    clear.hidden = !active;
    select(options.some((b) => b.idx === chosen) ? chosen : -1);
    void render();
  };
  const target = (el: EventTarget | null) =>
    +((el as Element | null)?.closest<SVGGElement>("[data-point]")?.dataset.point ?? -1);
  const place = ({ clientX, clientY }: MouseEvent) => {
    const { x, y } = svg.getBoundingClientRect();
    return [clientX - x, clientY - y] as const;
  };
  /** The bags within reach of a place, nearest first. A dot's centre comes before a bar that passes over it. */
  const near = (e: MouseEvent, x: number, y: number) => {
    const at = zoom.point(e);
    return screen
      .filter((s) => s.active && at.every((n) => n >= 0 && n <= 1))
      .map((s) => ({
        id: s.bag.idx,
        d: Math.min(
          ...s.dots.map((d) => length(x - d.x, y - d.y)),
          ...s.bars.map((b) => 3.65 + length(clamp(x, b.x, b.x + b.w) - x, clamp(y, b.y, b.y + b.h) - y)),
        ),
      }))
      .filter((a) => a.d < 11)
      .sort((a, b) => a.d - b.d)
      .map((a) => a.id);
  };
  const named = (el?: Element | null) => el?.closest("[data-point] text,.leader");
  svg.onpointermove = (e) => {
    // A bag the reader has picked stays until they pick another or close it.
    if (e.buttons || e.pointerType !== "mouse" || chosen >= 0) return;
    last = e;
    over((named(e.target as Element) ? undefined : near(e, ...place(e))[0]) ?? target(e.target));
  };
  // A finger leaves before its click, and Safari drops the click if highlighting then moves the mark it touched.
  svg.onpointerleave = (e) => {
    if (e.pointerType === "mouse" && chosen < 0) over(-1);
  };
  // Where on the drawing the first of a run of taps fell.
  let firstX = -99,
    firstY = 0,
    lifted: MouseEvent | undefined,
    empty = 0;
  svg.onpointerup = (e) => {
    lifted = e;
  };
  svg.onclick = (click) => {
    // A phone moves a tap's click onto a mark near the finger, which may not be the nearest.
    // In a fast double tap both releases can come before the first click, so a release far from a click is not its own.
    const e = lifted && apart(lifted, click) < 11 ? lifted : click;
    last = e;
    // Voice control and screen readers click a mark with no pointer, which leaves `detail` at 0.
    if (!click.detail) return select(target(click.target));
    if (zoom.dragged()) return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    if (named(el)) return select(target(el));
    const [x, y] = place(e),
      gap = length(x - firstX, y - firstY);
    // Taps under 3 px apart go through one list, the bags nearest the first of them: a finger moves a little, and the
    // page can scroll in between. Sorted again from each tap, a bag touching the chosen one would be skipped.
    if (tapped < 0 || gap >= 3 || tapped !== chosen) {
      firstX = x;
      firstY = y;
      tapped = -1;
    }
    const ids = near(e, firstX, firstY);
    tapped = ids[ids.indexOf(tapped) + 1] ?? ids[0] ?? target(e.target);
    select(tapped);
    // Two taps on empty space zoom in. Repeated taps on a mark still cycle through its neighbours.
    const twice = tapped < 0 && gap < 24 && e.timeStamp - empty < 300;
    if (twice) zoom.move(2, zoom.point(e));
    empty = tapped < 0 && !twice ? e.timeStamp : 0;
  };
  // Here rather than with the popup, which may still be loading or never come.
  addEventListener("keydown", (e) => {
    if (e.key === "Escape") select(-1);
  });
  addEventListener("click", (e) => {
    // A control does its own work: the units button changes the line's figures, for one.
    if (!card && !(e.target as Element).closest("svg,a,button,input,select,label,summary")) select(-1);
  });
  root.refresh();
  new IntersectionObserver(([entry]) => {
    out.classList.toggle("away", !entry?.isIntersecting);
  }).observe(root);
  const redraw = () => void render();
  new ResizeObserver(redraw).observe(svg);
  new MutationObserver(() => {
    write();
    redraw();
  }).observe(document.documentElement, {
    attributeFilter: ["data-theme", "data-units"],
  });
  systemDark.onchange = redraw;
}
const root = document.querySelector<Plot>("#vplot");
if (root)
  void load(root)
    .catch(() => load(root))
    .catch(() => {});
