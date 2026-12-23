import type { WeightChart } from "@cj/schema";
import { COMPACT_LINES } from "../compact-lines.ts";
import { GRAMS_PER_POUND } from "../scripts/units.ts";
import type { BagRecord, Box, ScreenBag } from "./place.ts";
import { boxesHit, layoutScreenBags, placeLabels, wrapTwoLines } from "./place.ts";

// Rounded up to tenths of a pixel, measured in Archivo 700 at 12px, starting at space.
// The external still image can fall back to the device sans-serif.
const advances = [
  24, 37, 55, 72, 67, 117, 92, 31, 44, 44, 49, 77, 37, 40, 37, 36, 72, 72, 72, 72, 72, 72, 72, 72, 72, 72, 41, 41, 77,
  77, 77, 74, 121, 87, 87, 89, 89, 82, 75, 97, 91, 37, 73, 88, 71, 105, 91, 96, 82, 96, 88, 82, 77, 90, 84, 116, 85, 84,
  79, 42, 36, 42, 77, 63, 28, 70, 73, 69, 73, 71, 39, 73, 73, 32, 32, 69, 32, 107, 73, 74, 73, 73, 46, 67, 42, 73, 66,
  96, 69, 66, 63, 48, 31, 48, 77,
];
export const measureName = (name: string) =>
  [...name].reduce((w, c) => w + (advances[c.charCodeAt(0) - 32] ?? 120), 0) / 10;

export type Shape = [string, Record<string, string | number>, (Shape[] | string)?];
export const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
export const fabrics = ["Nylon", "X-Pac", "UHMWPE", "ECOPAK", "Canvas", "Polyester"];
export const light = ["#163877", "#b7490b", "#007763", "#932182", "#734f08", "#697414"];
export const night = ["#73baff", "#ff9758", "#46d6bd", "#c8a1ff", "#ff82ab", "#c2d366"];
export function records(models: WeightChart["models"]): BagRecord[] {
  return models.map(([slug, fullName, shortName, classIdx, pts], idx) => {
    const builds = pts.map(([litres, grams, fabricIdx, imperial, name]) => ({
        litres,
        grams,
        fabricIdx,
        imperial,
        name,
      })),
      gs = pts.map((p) => p[1]),
      ls = pts.map((p) => p[0]);
    return {
      idx,
      slug,
      fullName,
      shortName,
      classIdx,
      builds,
      minG: Math.min(...gs),
      maxG: Math.max(...gs),
      minL: Math.min(...ls),
      maxL: Math.max(...ls),
    };
  });
}
export type Labels = WeightChart["phone"];

interface Scale {
  /** Litres left clear at each side. */
  pad: number;
  grams: number;
  pounds: number;
  /** The density guides, densest first. */
  metric: readonly number[];
  imperial: readonly number[];
}
export const SCALES = {
  backpacks: {
    pad: 3,
    grams: 200,
    pounds: 0.5,
    // Whole L/lb values spaced by slope, with smaller angular gaps towards the light end.
    metric: [110, 95, 80, 70, 60, 50, 45, 40, 35, 30, 25, 20, 15],
    imperial: [4, 5, 6, 7, 8, 9, 10, 12, 14, 17, 21, 28],
  },
  slings: {
    pad: 1,
    grams: 100,
    pounds: 0.25,
    metric: COMPACT_LINES.flatMap(([rate]) => rate ?? []),
    imperial: COMPACT_LINES.flatMap(([, rate]) => rate ?? []),
  },
} satisfies Record<string, Scale>;
const STEPS = [0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50];
export type ScaleName = keyof typeof SCALES;

/** The part of the chart in view: its left and top edges as shares of the whole, and the zoom each way. */
export interface View {
  x: number;
  y: number;
  kx: number;
  ky: number;
}
const WHOLE: View = { x: 0, y: 0, kx: 1, ky: 1 };

/** The litres and grams the whole chart covers: where each starts, and how far it runs. */
export function extent(bags: readonly BagRecord[], scale: Scale) {
  const x0 = Math.max(0, Math.floor(Math.min(...bags.map((b) => b.minL))) - scale.pad),
    low = Math.max(0, Math.floor(Math.min(...bags.map((b) => b.minG)) / 100) * 100 - 50);
  return {
    x0,
    dx: Math.ceil(Math.max(...bags.map((b) => b.maxL))) + scale.pad - x0,
    low,
    dy: Math.ceil(Math.max(...bags.map((b) => b.maxG)) / 100) * 100 + 80 - low,
  };
}

const txt = (x: number, y: number, s: string | number, a = "middle"): Shape => [
  "text",
  { x, y, "text-anchor": a },
  String(s),
];

export async function draw(
  bags: BagRecord[],
  W: number,
  H: number,
  active: Set<string> | null,
  imperial: boolean,
  dark: boolean,
  pause: () => Promise<void>,
  saved?: Labels,
  scale: Scale = SCALES.backpacks,
  view = WHOLE,
  /** The only bags to name, by index. */
  named?: ReadonlySet<number>,
  axesOnly = false,
) {
  const paper = dark ? "#15202b" : "#fff",
    palette = dark ? night : light;
  const zoomed = view.kx * view.ky > 1;
  const all = extent(bags, scale),
    dx = all.dx / view.kx,
    dy = all.dy / view.ky,
    x0 = all.x0 + view.x * all.dx,
    low = all.low + (1 - view.y - 1 / view.ky) * all.dy;
  const L = 43,
    T = 25,
    R = W - 17,
    B = H - 35,
    w = R - L,
    h = B - T;
  const X = (l: number) => L + (w * (l - x0)) / dx,
    Y = (g: number) => T + h * (1 - (g - low) / dy);
  const plot = { left: L, top: T, right: R, bottom: B, width: w, height: h };
  let grid = "";
  const axes: Shape[] = [];
  const step = (n: number) => STEPS.find((k) => k >= n) ?? 100,
    sx = step((dx * (w > 500 ? 64 : 37)) / w),
    u = imperial ? GRAMS_PER_POUND : 1,
    sy = view.ky > 1 ? step((dy * 60) / h / u) : imperial ? scale.pounds : scale.grams;
  for (let l = 0; l <= x0 + dx; l += sx) {
    const x = X(l);
    if (x < L || x > R) continue;
    grid += `M${x} ${T}V${B}`;
    axes.push(txt(x, B + 18, Number(l.toFixed(2))));
  }
  for (let g = 0; g <= (dy + low) / u; g += sy) {
    const y = Y(g * u);
    if (y < T || y > B) continue;
    grid += `M${L} ${y}H${R}`;
    axes.push(txt(L - 7, y + 4, Number(g.toFixed(2)), "end"));
  }

  const axis: Shape = [
    "g",
    { fill: "currentColor", "font-size": 11 },
    [
      txt(L - 7, 14, imperial ? "lb" : "g", "end"),
      txt(R, H - 3, "L"),
      ...axes,
      ["path", { d: grid, stroke: "currentColor", opacity: 0.1 }],
    ],
  ];
  if (axesOnly) return { shapes: [axis], plot, screen: [], packed: [], unplaced: [], seen: "" };
  const screen = layoutScreenBags(bags, active, X, Y, w < 500).filter(
    (s) => s.yBot > T && s.yTop < B && s.dots.some((d) => d.x > L && d.x < R),
  );
  const caps: Box[] = [],
    guides: Shape[] = [],
    ticks: Shape[] = [];
  const slope = (v: number) => (imperial ? u / v : v),
    densities = bags.flatMap((b) => b.builds.map((d) => d.grams / d.litres)),
    listed = imperial ? scale.imperial : scale.metric;
  // From the guide at or just past the densest mark to the one just past the lightest.
  const from = listed.findLastIndex((v) => slope(v) >= Math.max(...densities)),
    to = listed.findIndex((v) => slope(v) < Math.min(...densities));
  const rates = listed.slice(Math.max(0, from), to < 0 ? undefined : to + 1);
  const inks = dark
    ? [
        "#e66680",
        "#e76b6e",
        "#e8705c",
        "#ec8160",
        "#ee9466",
        "#e8a863",
        "#d9bc63",
        "#a9c66f",
        "#86c27f",
        "#67bc8c",
        "#52b79a",
        "#45b0a4",
      ]
    : [
        "#962434",
        "#a52e2e",
        "#b23a28",
        "#bc5030",
        "#c46c37",
        "#c1853c",
        "#a48e3b",
        "#7c9c4d",
        "#5c945a",
        "#3f8f63",
        "#2e8a70",
        "#1b8378",
      ];
  if (rates.length > inks.length) inks.unshift(dark ? "#dc6194" : "#872448");
  const slopes = rates.map(slope);
  const unplaced: number[] = [];
  function caption(x: number, y: number, k: number) {
    // Keep horizontal placements first. Where the fan narrows, turn the caption about the
    // same centre (18 left and 4 up from its anchor) and try either side of its line.
    for (const vertical of [false, true]) {
      for (const shift of vertical ? [0, 2, -2, 4, -4] : [0, 4, 8, 12, 16, 20, 24, 28, 32, -1]) {
        for (let offset = vertical ? 22 : 0; offset < h; offset += vertical || shift ? 10 : 21) {
          const ay = y + (vertical ? 4 : 14) + offset;
          const at = x - 3 - (offset * w * dy) / (h * dx * k);
          const ax = clamp(at + shift + (vertical ? 21 : 0), L + (vertical ? 26 : 48), R - 3);
          const box = vertical ? { x: ax - 26, y: ay - 24, w: 16, h: 40 } : { x: ax - 48, y: ay - 12, w: 48, h: 16 };
          if (box.y + box.h > B || at < L - 3) break;
          /** How far right of the anchor the guide is at this height. */
          const right = (s: number, atY: number) => X((low + (dy * (B - atY)) / h) / s) - ax,
            off = (s: number) => Math.abs(right(s, ay - 4) + 18);
          // The caption is nearest its own guide. All slopes rise to the right, so a crossing must enter between these
          // opposite corners.
          if (
            slopes.some(
              (s) =>
                s !== k &&
                (off(s) < off(k) ||
                  ((vertical || shift >= 0 || W < 500) &&
                    right(s, box.y) > (vertical ? -26 : -38) &&
                    right(s, box.y + box.h) < (vertical ? -10 : 0))),
            )
          )
            continue;
          if (caps.some((c) => boxesHit(c, box, vertical ? 0 : 4))) continue;
          const half = vertical ? 18 : shift ? 20 : 24;
          if (
            screen.some(
              (b) =>
                Math.abs(b.x - ax + half) < (vertical ? 16 : shift ? 28 : 34) &&
                b.yTop < box.y + box.h + 5 &&
                b.yBot > box.y - 7,
            )
          )
            continue;
          return { ax, ay, box, vertical };
        }
      }
    }
    // A guide with no clear place for its caption is left out.
    unplaced.push(k);
    return null;
  }
  for (const [index, k] of slopes.entries()) {
    const x = Math.min(R, X((low + dy) / k)),
      y = Math.max(T, Y((x0 + dx) * k));
    if (x < L || y > B) continue;
    const at = caption(x, y, k);
    if (!at) continue;
    const { ax, ay, box, vertical } = at;
    guides.push([
      "path",
      {
        class: "ray",
        d: `M${X(0)} ${Y(0)}L${x} ${y}`,
        color: inks[Math.round((index * (inks.length - 1)) / (rates.length - 1))] ?? "currentColor",
        stroke: "currentColor",
        "stroke-dasharray": "5 5",
        opacity: ".55",
      },
    ]);
    const tick = txt(ax, ay, rates[index] + (imperial ? " L/lb" : " g/L"), vertical ? "middle" : "end");
    if (vertical) Object.assign(tick[1], { "writing-mode": "vertical-rl", dx: -18, dy: -4 });
    ticks.push(tick);
    caps.push(box);
  }

  const tenths = (x = 0) => Math.round(10 * x);
  // A name's place is kept from its bag's first mark, so a saved one moves with its bag.
  const mark = (s?: ScreenBag) => [tenths(s?.dots[0]?.x), tenths(s?.dots[0]?.y)] as const;
  const packed =
    saved ??
    (
      await placeLabels(
        named?.size ? screen.filter((s) => named.has(s.bag.idx)) : screen,
        plot,
        caps,
        measureName,
        pause,
        zoomed,
      )
    ).map(({ bagIdx, x, y, align, lines, leader: p }): Labels[number] => {
      const [a, b] = mark(screen.find((s) => s.bag.idx === bagIdx));
      return [
        bagIdx,
        tenths(x) - a,
        tenths(y) - b,
        align,
        lines.length > 1,
        p && [tenths(p.x1) - a, tenths(p.y1) - b, tenths(p.x2) - a, tenths(p.y2) - b],
      ];
    });
  const content: Shape[] = [],
    splits = new Map<string, Shape>();
  /** A fabric's colour, or equal slices of each fabric's where builds share a mark. */
  const paint = (ids: number[]) => {
    const [first = "currentColor", ...rest] = ids.map((i) => palette[i] ?? "currentColor");
    if (!rest.length) return first;
    const id = `split-${ids.join("-")}`;
    splits.set(id, [
      "linearGradient",
      { id },
      [first, ...rest].flatMap((colour, i) =>
        [i, i + 1].map((n): Shape => ["stop", { offset: n / ids.length, "stop-color": colour }]),
      ),
    ]);
    return `url(#${id})`;
  };
  for (const s of screen) {
    const { x, yTop, yBot, bag: b } = s,
      i = b.idx,
      l = packed.find((l) => l[0] === i),
      at = mark(s),
      p = l?.[5]?.map((n, j) => (n + (at[j % 2] ?? 0)) / 10);
    const a: Shape[] = [];
    if (s.hasRange)
      a.push([
        "rect",
        {
          class: "range-bar",
          x: x - 1.65,
          y: yTop,
          width: 3.3,
          height: yBot - yTop,
          rx: 2,
          stroke: "currentColor",
          fill: "currentColor",
          "fill-opacity": 0.12,
          "stroke-opacity": 0.85,
        },
      ]);
    if (p) a.push(["path", { class: "leader", d: `M${p[0]} ${p[1]}L${p[2]} ${p[3]}`, stroke: "currentColor" }]);
    for (const d of s.dots.toReversed()) {
      const { r, y } = d,
        colour = paint(d.fabrics),
        attr = { class: "build-dot", fill: colour, stroke: paper, "stroke-width": 1.3 };
      a.push(
        b.classIdx === 2
          ? ["circle", { ...attr, cx: d.x, cy: y, r: r - 0.4, fill: paper, stroke: colour, "stroke-width": 2 }]
          : b.classIdx
            ? ["rect", { ...attr, x: d.x - r * 0.81, y: y - r * 0.81, width: r * 1.62, height: r * 1.62 }]
            : ["circle", { ...attr, cx: d.x, cy: y, r }],
      );
    }
    if (l) {
      const [, x, y, align, wrap] = l;
      const lines = (wrap && wrapTwoLines(b.shortName)) || [b.shortName];
      lines.forEach((line, j) => {
        a.push(
          txt(
            (x + at[0]) / 10,
            (y + at[1]) / 10 + j * 15,
            line,
            { left: "start", right: "end", center: "middle" }[align],
          ),
        );
      });
    }
    content.push(["g", { "data-point": i, "data-m": b.slug, ...(s.active ? {} : { "data-dim": "" }) }, a]);
  }
  const shapes: Shape[] = [
    [
      "defs",
      {},
      [["clipPath", { id: "chartPlot" }, [["rect", { x: L, y: T, width: w, height: h }]]], ...splits.values()],
    ],
    axis,
    [
      "g",
      { "clip-path": "url(#chartPlot)", fill: "currentColor" },
      [...guides, ["g", { "font-size": 11 }, ticks], ...content],
    ],
  ];
  // Three figures tell the two ends apart at the closest zoom.
  const range = (...ends: number[]) => ends.map((n) => +n.toPrecision(3)).join(" to ");
  const seen = `Bags in view: ${screen.filter((s) => s.active).length}, ${range(x0, x0 + dx)} L, ${range(low / u, (low + dy) / u)} ${imperial ? "lb" : "g"}`;
  return { shapes, screen, packed, plot, unplaced, seen };
}
