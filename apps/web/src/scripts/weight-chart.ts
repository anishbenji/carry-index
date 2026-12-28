import type { WeightChart } from "@cj/schema";
import { comparison } from "../weight/compare.ts";
import type { Labels, Shape } from "../weight/draw.ts";
import { clamp, draw, measureName, records } from "../weight/draw.ts";
import type { BagRecord, ScreenBag } from "../weight/place.ts";
import { length } from "../weight/place.ts";
import type { Bar } from "../weight/zoom.ts";
import { apart, zoomable } from "../weight/zoom.ts";
import type { GROUP_KEYS } from "./listing-rules.ts";
import { verifiedText } from "./verified-asset.ts";

/** How long after the last movement names are placed again. */
const PAUSE = 110;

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
async function load(root: Plot) {
  const { json: url, integrity } = root.dataset;
  if (!url || !integrity) return;
  // The seal validates the schema. Integrity binds the response to those exact bytes.
  const data: WeightChart = JSON.parse(await verifiedText({ url, integrity }, AbortSignal.timeout(12000)));
  const bags = records(data.models),
    { scale } = data,
    { fabrics, light, night } = scale;
  const ui = root.querySelector<HTMLElement>(".plot-controls");
  const svg = root.querySelector<SVGSVGElement>("svg.chart");
  const axes = root.querySelector(".touch-axes");
  if (!svg || !ui || !axes) return;
  const [row, pick, held, out, tip, said] = ui.children as unknown as [
    HTMLElement,
    HTMLSelectElement,
    HTMLElement,
    HTMLOutputElement,
    HTMLElement,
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
    anchor: Element | null = null;
  const cache = new Map<string, Labels>([
    ["348:false", data.phone],
    ["1082:false", data.wide],
  ]);
  const position = () => {
    // Runs on every scroll, and even an unchanged write counts as a change to the page.
    tip.hidden ||= true;
    if (!anchor?.isConnected) return;
    const r = anchor.getBoundingClientRect(),
      s = svg.getBoundingClientRect();
    const bottom = Math.min(s.bottom - 35, innerWidth <= 760 ? out.getBoundingClientRect().top : innerHeight);
    const top = Math.max(s.top + 25, 0),
      x = r.x + r.width / 2;
    const overChart = (y: number) => document.elementFromPoint(x, y)?.closest("svg") === svg;
    if (
      r.top < top ||
      r.bottom > bottom ||
      x < s.left + 43 ||
      x > s.right - 17 ||
      !overChart(r.top + 1) ||
      !overChart(r.bottom - 1)
    )
      return;
    tip.hidden = false;
    tip.style.left = `${clamp(r.x + 16, s.left, Math.min(innerWidth, s.right) - tip.offsetWidth - 4)}px`;
    let y = r.top - tip.offsetHeight - 4;
    if (y < top || !overChart(y)) y = r.bottom + 4;
    tip.style.top = `${clamp(y, top, bottom - tip.offsetHeight)}px`;
  };
  const settings = document.documentElement.dataset;
  const systemDark = matchMedia("(prefers-color-scheme: dark)");
  const imperial = () => settings.units === "imperial";
  const about = (i: number) => {
    const b = bags[i];
    return b
      ? `${b.fullName} · ${b.volume ?? `${b.minL}${b.minL === b.maxL ? "" : `–${b.maxL}`} L`} · ${[...new Set(b.builds.map((d) => `${d.name ?? fabrics[d.fabricIdx]} ${imperial() ? d.imperial : `${d.grams} g`}`.trim()))].join(" / ")}`
      : "";
  };
  const { picks, toggle, write } = comparison(held, pick, about, () => {
    const { top } = svg.getBoundingClientRect();
    select(-1);
    write();
    // The list grows above the chart, which stays where the reader has it. Measured again here, as some browsers have
    // already put it back.
    scrollBy(0, svg.getBoundingClientRect().top - top);
    said.textContent = `Bags compared: ${picks.size}`;
    void render();
  });
  const highlight = (i: number) => {
    hover = i;
    const id = i < 0 ? chosen : i;
    for (const g of svg.querySelectorAll(".hot")) g.classList.remove("hot");
    svg.classList.toggle("active", picks.size > 0);
    anchor = null;
    for (const j of new Set([...picks, id])) {
      const g = svg.querySelector(`[data-point="${j}"]`);
      if (!g) continue;
      svg.classList.add("active");
      g.classList.add("hot");
      g.parentNode?.appendChild(g);
      if (j === id && !g.querySelector("text")) anchor = g.lastElementChild;
    }
    tip.textContent = bags[id]?.shortName ?? "";
    out.classList.toggle("pinned", id >= 0);
    const text = about(id) || (picks.size ? "" : hint);
    // New text here makes the browser restyle the whole page, even when it says the same.
    if (out.textContent !== text) out.textContent = text;
    compare.ariaDisabled = String(chosen < 0);
    compare.textContent = picks.has(chosen) ? "Remove" : "Add to compare";
    fit.ariaDisabled = String(!these().length);
    position();
  };
  const select = (i: number) => {
    chosen = i;
    pick.value = String(i);
    // A compared bag the filters leave out is on the chart but not in the picker.
    if (pick.selectedIndex < 0) pick.value = "-1";
    highlight(-1);
  };
  const find = (i: number) => {
    select(i);
    const bag = bags[i];
    if (bag && !screen.some((s) => s.bag === bag)) zoom.show([bag], true);
  };
  pick.onchange = () => find(+pick.value);
  // Some platforms open the native menu on Down without committing a change.
  // Plain arrows preview each bag. Alt+Down and Space still open the menu.
  pick.onkeydown = (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const delta = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!delta) return;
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
    const dark = settings.theme === "dark" || (settings.theme !== "light" && systemDark.matches);
    const [active] = matched(root);
    // A held bag stays on the chart whatever the filters leave.
    if (active) for (const i of picks) active.add(bags[i]?.slug ?? "");
    const key = !active && !picks.size && !zoom.on() && `${w}:${imperial()}`;
    const result = await draw(
      bags,
      w,
      h,
      active,
      imperial(),
      dark,
      () => new Promise((resolve) => setTimeout(() => n === serial && resolve())),
      moving ? labels : key ? cache.get(key) : undefined,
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
    if (key && !moving) cache.set(key, labels);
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
    svg.ariaBusy = "false";
    if (timer) said.textContent = result.seen;
    timer = 0;
  };
  const zoom = zoomable(svg, bar, scale, out, render);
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
    if (chosen >= 0 && !toggle(chosen)) out.textContent = "Remove a bag to compare another.";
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
  svg.onpointermove = (e) => {
    if (!e.buttons && e.pointerType === "mouse" && target(e.target) !== hover) highlight(target(e.target));
  };
  // A finger leaves before its click, and Safari drops the click if highlighting then moves the mark it touched.
  svg.onpointerleave = (e) => {
    if (e.pointerType === "mouse") highlight(-1);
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
    // Voice control and screen readers click a mark with no pointer, which leaves `detail` at 0.
    if (!click.detail) return select(target(click.target));
    if (zoom.dragged()) return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    if (el?.closest("[data-point] text,.leader")) return select(target(el));
    const at = zoom.point(e),
      r = svg.getBoundingClientRect(),
      x = e.clientX - r.x,
      y = e.clientY - r.y,
      off = (x: number, y: number) => length(x - firstX, y - firstY),
      gap = off(x, y);
    // Taps under 3 px apart go through one list, the bags nearest the first of them: a finger moves a little, and the
    // page can scroll in between. Sorted again from each tap, a bag touching the chosen one would be skipped.
    if (tapped < 0 || gap >= 3 || tapped !== chosen) {
      firstX = x;
      firstY = y;
      tapped = -1;
    }
    // Prefer a dot's centre over a range behind it, regardless of SVG paint order.
    const near = screen
      .filter((s) => s.active && at.every((n) => n >= 0 && n <= 1))
      .map((s) => ({
        id: s.bag.idx,
        d: Math.min(
          ...s.dots.map((d) => off(d.x, d.y)),
          ...s.bars.map(({ x, y, w, h }) => 3.65 + off(clamp(firstX, x, x + w), clamp(firstY, y, y + h))),
        ),
      }))
      .filter((a) => a.d < 11)
      .sort((a, b) => a.d - b.d);
    tapped = near[near.findIndex((a) => a.id === tapped) + 1]?.id ?? near[0]?.id ?? target(e.target);
    select(tapped);
    // Two taps on empty space zoom in. Repeated taps on a mark still cycle through its neighbours.
    const twice = tapped < 0 && gap < 24 && e.timeStamp - empty < 300;
    if (twice) zoom.move(2, at);
    empty = tapped < 0 && !twice ? e.timeStamp : 0;
  };
  root.refresh();
  window.addEventListener("scroll", position, true);
  new IntersectionObserver(([entry]) => {
    out.classList.toggle("away", !entry?.isIntersecting);
  }).observe(root);
  const redraw = () => void render();
  new ResizeObserver(redraw).observe(svg);
  new MutationObserver(() => {
    write();
    redraw();
  }).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme", "data-units"],
  });
  systemDark.addEventListener("change", redraw);
}
const root = document.querySelector<Plot>("#vplot");
if (root)
  void load(root)
    .catch(() => load(root))
    .catch(() => {});
