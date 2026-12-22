import type { WeightChart } from "@cj/schema";
import { COMPACT_LINES } from "../chart.ts";
import { GRAMS_PER_POUND } from "../scripts/units.ts";
import type { BagRecord, Box } from "./place.ts";
import { layoutScreenBags, placeLabels, wrapTwoLines } from "./place.ts";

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
export const fabrics = ["Nylon", "X-Pac", "UHMWPE", "EcoPak", "Canvas", "Polyester"];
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
    metric: [95, 80, 70, 60, 50, 45, 40, 35, 30, 25, 20, 15],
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
export type ScaleName = keyof typeof SCALES;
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
) {
  const paper = dark ? "#15202b" : "#fff",
    palette = dark ? night : light;
  const x0 = Math.max(0, Math.floor(Math.min(...bags.map((b) => b.minL))) - scale.pad),
    dx = Math.ceil(Math.max(...bags.map((b) => b.maxL))) + scale.pad - x0;
  const low = Math.max(0, Math.floor(Math.min(...bags.map((b) => b.minG)) / 100) * 100 - 50),
    dy = Math.ceil(Math.max(...bags.map((b) => b.maxG)) / 100) * 100 + 80 - low;
  const L = 43,
    T = 25,
    R = W - 17,
    B = H - 35,
    w = R - L,
    h = B - T;
  const X = (l: number) => L + (w * (l - x0)) / dx,
    Y = (g: number) => T + h * (1 - (g - low) / dy);
  const plot = { left: L, top: T, right: R, bottom: B, width: w, height: h };
  const screen = layoutScreenBags(bags, active, X, Y, w < 500);
  let grid = "";
  const caps: Box[] = [],
    axes: Shape[] = [],
    guides: Shape[] = [],
    ticks: Shape[] = [];
  const txt = (x: number, y: number, s: string | number, a = "middle"): Shape => [
    "text",
    { x, y, "text-anchor": a },
    String(s),
  ];
  const sx = [1, 2, 5, 10, 20, 50].find((k) => k >= (dx * (w > 500 ? 64 : 37)) / w) ?? 100,
    u = imperial ? GRAMS_PER_POUND : 1,
    sy = imperial ? scale.pounds : scale.grams;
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
  const slopes = rates.map(slope);
  const gramsAt = (py: number) => low + (dy * (B - py)) / h;
  const unplaced: number[] = [];
  function caption(x: number, y: number, k: number) {
    // Preserve the edge placements first. If blocked, slide the caption across its own guide.
    for (const shift of W < 500 ? [0, 4, 8, 12, 16, 20, 24, 28, 32] : [0]) {
      for (let offset = 0; offset < h; offset += shift ? 10 : 21) {
        const ay = y + 14 + offset;
        const at = x - 3 - (offset * w * dy) / (h * dx * k);
        if (ay > B - 4 || at < L - 3) break;
        const ax = clamp(at + shift, L + 48, R - 3);
        // All slopes rise to the right. A crossing must enter between these opposite corners.
        if (W < 500 && slopes.some((s) => s !== k && X(gramsAt(ay - 12) / s) > ax - 38 && X(gramsAt(ay + 4) / s) < ax))
          continue;
        if (caps.some((c) => Math.abs(c.x - ax + 48) < 52 && Math.abs(c.y - ay + 12) < 20)) continue;
        const half = shift ? 20 : 24;
        if (screen.some((b) => Math.abs(b.x - ax + half) < (shift ? 28 : 34) && b.yTop < ay + 9 && b.yBot > ay - 19))
          continue;
        return { ax, ay };
      }
    }
    // Keep the guide visible even on screens narrower than the supported layouts.
    unplaced.push(k);
    return { ax: R - 3, ay: clamp(y + 14, T + 14, B - 4) };
  }
  const rays: string[] = [];
  for (const [index, k] of slopes.entries()) {
    const x = Math.min(R, X((low + dy) / k)),
      y = Math.max(T, Y((x0 + dx) * k));
    if (x < L || y > B) continue;
    const { ax, ay } = caption(x, y, k);
    rays.push(
      `M${Math.max(L, X(low / k)).toFixed(1)} ${Math.min(B, Y(x0 * k)).toFixed(1)}L${x.toFixed(1)} ${y.toFixed(1)}`,
    );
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
    ticks.push(txt(ax, ay, rates[index] + (imperial ? " L/lb" : " g/L"), "end"));
    caps.push({ x: ax - 48, y: ay - 12, w: 48, h: 16 });
  }

  const tenths = (x: number) => Math.round(10 * x);
  const packed =
    saved ??
    (await placeLabels(screen, plot, caps, measureName, 12, pause)).map(
      ({ bagIdx, x, y, align, lines, leader: p }): Labels[number] => [
        bagIdx,
        tenths(x),
        tenths(y),
        align,
        lines.length > 1,
        p ? [tenths(p.x1), tenths(p.y1), tenths(p.x2), tenths(p.y2)] : null,
      ],
    );
  const labels = packed.map(([bagIdx, x, y, align, wrap, l]) => {
    const name = bags[bagIdx]?.shortName ?? "";
    return {
      bagIdx,
      x: x / 10,
      y: y / 10,
      align,
      lines: (wrap && wrapTwoLines(name)) || [name],
      lineHeight: 15,
      leader: l && { ax: l[0] / 10, ay: l[1] / 10, x2: l[2] / 10, y2: l[3] / 10 },
    };
  });
  const by = new Map(labels.map((l) => [l.bagIdx, l]));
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
      l = by.get(i),
      p = l?.leader;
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
    if (p) a.push(["path", { class: "leader", d: `M${p.ax} ${p.ay}L${p.x2} ${p.y2}`, stroke: "currentColor" }]);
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
    if (l)
      l.lines.forEach((line, j) => {
        a.push(txt(l.x, l.y + j * l.lineHeight, line, { left: "start", right: "end", center: "middle" }[l.align]));
      });
    content.push(["g", { "data-point": i, "data-m": b.slug, ...(s.active ? {} : { "data-dim": "" }) }, a]);
  }
  const shapes: Shape[] = [
    [
      "defs",
      {},
      [["clipPath", { id: "chartPlot" }, [["rect", { x: L, y: T, width: w, height: h }]]], ...splits.values()],
    ],
    [
      "g",
      { fill: "currentColor", "font-size": 11 },
      [txt(L - 7, 14, imperial ? "lb" : "g", "end"), txt(R, H - 3, "L"), ...axes],
    ],
    [
      "g",
      { "clip-path": "url(#chartPlot)", fill: "currentColor" },
      [
        ["path", { d: grid, stroke: "currentColor", opacity: 0.1 }],
        ...guides,
        ["g", { "font-size": 11 }, ticks],
        ...content,
      ],
    ],
  ];
  return { shapes, screen, packed, plot, unplaced, rays: rays.join("") };
}
