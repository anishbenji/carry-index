import type { Labels, ScaleName, Shape } from "../weight/draw.ts";
import { clamp, draw, fabrics, light, measureName, night, records, SCALES } from "../weight/draw.ts";
import { unpackChart } from "../weight/pack.ts";
import type { ScreenBag } from "../weight/place.ts";
import type { GROUP_KEYS } from "./listing-rules.ts";
import { add, verifiedText } from "./verified-asset.ts";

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
  const { json: url, integrity, scale } = root.dataset;
  if (!url || !integrity) return;
  // The seal validates the schema. Integrity binds the response to those exact bytes.
  const data = unpackChart(JSON.parse(await verifiedText({ url, integrity }, AbortSignal.timeout(12000))));
  const bags = records(data.models);
  const ui = root.querySelector<HTMLElement>(".plot-controls");
  const svg = root.querySelector<SVGSVGElement>("svg.chart");
  if (!svg || !ui) return;
  const title = add(ui, "b"),
    clear = add(ui, "button", "Clear filters");
  add(ui, "br");
  const pick = add(ui, "select"),
    out = add(ui, "output"),
    tip = add(ui, "strong");
  pick.setAttribute("aria-label", "Find a bag");
  out.setAttribute("aria-live", "polite");
  const picture = root.querySelector("picture");

  let chosen = -1,
    hover = -1,
    serial = 0,
    screen: ScreenBag[] = [],
    anchor: Element | null = null;
  const cache = new Map<string, Labels>([
    ["348:false", data.phone],
    ["1082:false", data.wide],
  ]);
  const position = () => {
    tip.hidden = true;
    if (!anchor?.isConnected) return;
    const r = anchor.getBoundingClientRect(),
      s = svg.getBoundingClientRect();
    const bottom = Math.min(s.bottom - 35, innerWidth <= 760 ? out.getBoundingClientRect().top : innerHeight);
    const top = Math.max(s.top + 25, 0),
      x = r.x + r.width / 2;
    if (
      r.top < top ||
      r.bottom > bottom ||
      [r.top + 1, r.bottom - 1].some((y) => document.elementFromPoint(x, y)?.closest("svg") !== svg)
    )
      return;
    tip.hidden = false;
    tip.style.left = `${clamp(r.x + 16, s.left, Math.min(innerWidth, s.right) - tip.offsetWidth - 4)}px`;
    let y = r.top - tip.offsetHeight - 4;
    if (y < top || document.elementFromPoint(x, y)?.closest("svg") !== svg) y = r.bottom + 4;
    tip.style.top = `${clamp(y, top, bottom - tip.offsetHeight)}px`;
  };
  const imperial = () => document.documentElement.dataset.units === "imperial";
  const highlight = (i: number) => {
    hover = i;
    const id = i < 0 ? chosen : i,
      b = bags[id],
      g = svg.querySelector(`[data-point="${id}"]`);
    svg.querySelector(".hot")?.classList.remove("hot");
    svg.classList.toggle("active", !!g);
    if (g) {
      g.classList.add("hot");
      g.parentNode?.appendChild(g);
    }
    anchor = g && !g.querySelector("text") ? g.lastElementChild : null;
    tip.textContent = b?.shortName ?? "";
    out.classList.toggle("pinned", !!b);
    out.textContent = b
      ? `${b.fullName} · ${b.minL}${b.minL === b.maxL ? "" : `–${b.maxL}`} L · ${[...new Set(b.builds.map((d) => `${d.name ?? fabrics[d.fabricIdx]} ${imperial() ? d.imperial : `${d.grams} g`}`.trim()))].join(" / ")}`
      : `Choose a bag to see its ${bags[0]?.builds[0]?.name === undefined ? "fabrics" : "versions"} and weights. Tap again to cycle through nearby bags.`;
    position();
  };
  const select = (i: number) => {
    chosen = i;
    pick.value = String(i);
    highlight(-1);
  };
  pick.onchange = () => select(+pick.value);
  // Some platforms open the native menu on Down without committing a change.
  // Plain arrows preview each bag. Alt+Down and Space still open the menu.
  pick.onkeydown = (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const delta = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (!delta) return;
    event.preventDefault();
    const next = pick.options[pick.selectedIndex + delta];
    if (next) select(+next.value);
  };
  clear.onclick = () => {
    root.clear?.();
    pick.focus({ preventScroll: true });
  };
  const render = async () => {
    const n = ++serial,
      w = svg.clientWidth,
      h = svg.clientHeight;
    if (w <= 60 || !h || matchMedia("print").matches) return;
    const dark =
      document.documentElement.dataset.theme === "dark" ||
      (document.documentElement.dataset.theme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
    const [active] = matched(root);
    const key = `${w}:${imperial()}`;
    const result = await draw(
      bags,
      w,
      h,
      active,
      imperial(),
      dark,
      () => new Promise((resolve) => setTimeout(resolve, 0)),
      active ? undefined : cache.get(key),
      SCALES[scale as ScaleName],
    );
    if (n !== serial) return;
    if (!active) cache.set(key, result.packed);
    screen = result.screen;
    svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    svg.replaceChildren(...result.shapes.map(makeShape));
    // Optional Archivo can leave a wider system face on the first visit. Fit only
    // overflowing runs to their reserved width, reading all metrics before writing.
    const widths = [...svg.querySelectorAll("text")].map((label) => {
      const max = label.closest("[data-point]") ? measureName(label.textContent ?? "") : 36;
      return { label, max, width: label.getComputedTextLength() };
    });
    for (const { label, max, width } of widths)
      if (width > max) {
        label.setAttribute("lengthAdjust", "spacingAndGlyphs");
        label.setAttribute("textLength", String(max));
      }
    picture?.remove();
    root.querySelectorAll<HTMLElement>("small span").forEach((e, i) => {
      e.hidden = !bags.some((b) => (!active || active.has(b.slug)) && b.builds.some((d) => d.fabricIdx === i));
      e.style.setProperty("--ink", (dark ? night : light)[i] ?? "");
    });
    highlight(hover);
  };
  root.refresh = () => {
    const [active, text] = matched(root);
    const options = bags
      .filter((b) => !active || active.has(b.slug))
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
    pick.replaceChildren(
      new Option(`Find a bag (${options.length})`, "-1"),
      ...options.map((b) => new Option(b.fullName, String(b.idx))),
    );
    title.textContent = `${text || "All bags"} · ${options.length} of ${bags.length}`;
    clear.hidden = !active;
    select(options.some((b) => b.idx === chosen) ? chosen : -1);
    void render();
  };
  const target = (e: MouseEvent) =>
    Number((e.target as Element).closest<SVGGElement>("[data-point]")?.dataset.point ?? -1);
  svg.onpointermove = (e) => {
    if (!e.buttons && e.pointerType === "mouse" && target(e) !== hover) highlight(target(e));
  };
  svg.onpointerleave = () => highlight(-1);
  let last: MouseEvent | undefined;
  svg.onclick = (e) => {
    const el = e.target as Element;
    if (el.closest("[data-point] text,.leader")) return select(target(e));
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM()?.inverse());
    // Prefer a dot's centre over a range behind it, regardless of SVG paint order.
    const near = screen
      .filter((s) => s.active)
      .map((s) => ({
        id: s.bag.idx,
        d: Math.min(
          ...s.dots.map((d) => Math.hypot(d.x - p.x, d.y - p.y)),
          s.hasRange ? 2 + Math.hypot(s.x - p.x, clamp(p.y, s.yTop, s.yBot) - p.y) : Infinity,
        ),
      }))
      .filter((a) => a.d < 11)
      .sort((a, b) => a.d - b.d);
    const repeat = last && Math.hypot(e.clientX - last.clientX, e.clientY - last.clientY) < 3;
    last = e;
    const index = repeat ? near.findIndex((a) => a.id === chosen) : -1;
    select(near[index + 1]?.id ?? near[0]?.id ?? target(e));
  };
  root.refresh();
  window.addEventListener("scroll", position, true);
  new IntersectionObserver(([entry]) => {
    out.classList.toggle("away", !entry?.isIntersecting);
  }).observe(root);
  new ResizeObserver(render).observe(svg);
  new MutationObserver(render).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme", "data-units"],
  });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", render);
}
const root = document.querySelector<Plot>("#vplot");
if (root)
  void load(root)
    .catch(() => load(root))
    .catch(() => {});
