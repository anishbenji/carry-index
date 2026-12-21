import type { WeightChart } from "@cj/schema";
import type { BagRecord, Box } from "./place.ts";
import { layoutScreenBags, placeLabels, wrapTwoLines } from "./place.ts";
export type Shape = [string, Record<string, string | number>, (Shape[] | string)?];
export const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
export const fabrics = ["Nylon", "X-Pac", "UHMWPE", "EcoPak", "Canvas", "Polyester"];
export const light = ["#163877", "#b7490b", "#007763", "#932182", "#734f08", "#697414"];
export const night = ["#73baff", "#ff9758", "#46d6bd", "#c8a1ff", "#ff82ab", "#c2d366"];
export function records(models: WeightChart["models"]): BagRecord[] {
  return models.map(([slug, fullName, shortName, classIdx, pts], idx) => {
    const builds = pts.map(([litres, grams, fabricIdx, imperial]) => ({ litres, grams, fabricIdx, imperial })),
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
export async function draw(
  bags: BagRecord[],
  W: number,
  H: number,
  active: Set<string> | null,
  imperial: boolean,
  dark: boolean,
  measure: (s: string) => number,
  pause: () => Promise<void>,
  saved?: Labels,
) {
  const paper = dark ? "#15202b" : "#fff",
    palette = dark ? night : light;
  const x0 = Math.floor(Math.min(...bags.map((b) => b.minL))) - 3,
    dx = Math.ceil(Math.max(...bags.map((b) => b.maxL))) + 3 - x0;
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
  const screen = layoutScreenBags(bags, active, X, Y, plot, w < 500);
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
  const step = (n: number) =>
    [0.01, 0.02, 0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000].find((k) => k >= n) ??
    1000;
  const sx = step((dx * (w > 500 ? 64 : 37)) / w),
    u = imperial ? 453.59237 : 1,
    sy = step(imperial ? 0.5 : 200);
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
  const rates = imperial ? [7, 8, 9, 10, 11, 12, 15, 20, 30] : [65, 60, 55, 50, 45, 40, 35, 30, 25, 20, 15];
  const rays: string[] = [];
  for (const v of rates) {
    const k = imperial ? u / v : v,
      x = Math.min(R, X((low + dy) / k)),
      y = Math.max(T, Y((x0 + dx) * k));
    if (x < L || y > B) continue;
    const ink = (
      paper === "#fff"
        ? [
            "#1b8378",
            "#2e8a70",
            "#3f8f63",
            "#5c945a",
            "#7c9c4d",
            "#a48e3b",
            "#c1853c",
            "#c46c37",
            "#bc5030",
            "#b23a28",
            "#962434",
          ]
        : [
            "#45b0a4",
            "#52b79a",
            "#67bc8c",
            "#86c27f",
            "#a9c66f",
            "#d9bc63",
            "#e8a863",
            "#ee9466",
            "#ec8160",
            "#e8705c",
            "#e66680",
          ]
    )[clamp(Math.round(k / 5) - 3, 0, 10)];
    const ax = x - 3,
      ay = y + 13;
    if (
      ax > L + 56 &&
      ay < B &&
      !caps.some((c) => Math.abs(c.x - ax + 56) < 65 && Math.abs(c.y - ay + 12) < 42) &&
      !screen.some((b) => Math.abs(b.x - ax + 27) < 36 && b.yTop < ay + 7 && b.yBot > ay - 18)
    ) {
      rays.push(
        `M${Math.max(L, X(low / k)).toFixed(1)} ${Math.min(B, Y(x0 * k)).toFixed(1)}L${x.toFixed(1)} ${y.toFixed(1)}`,
      );
      guides.push([
        "path",
        {
          class: "ray",
          d: `M${X(0)} ${Y(0)}L${x} ${y}`,
          color: ink ?? "currentColor",
          stroke: "currentColor",
          "stroke-dasharray": "5 5",
          opacity: ".55",
        },
      ]);
      ticks.push(txt(ax, ay, v + (imperial ? " L/lb" : " g/L"), "end"));
      caps.push({ x: ax - 56, y: ay - 12, w: 56, h: 16 });
    }
  }

  const tenths = (x: number) => Math.round(10 * x);
  const packed =
    saved ??
    (await placeLabels(screen, plot, caps, measure, 12, pause)).map(
      ({ bagIdx, x, y, align, lines, leader: p }): Labels[number] => [
        bagIdx,
        tenths(x),
        tenths(y),
        align,
        lines.length > 1,
        p ? [tenths(p.ax), tenths(p.ay), tenths(p.x2), tenths(p.y2)] : null,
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
  const content: Shape[] = [];
  for (const s of screen) {
    if (!s.visible) continue;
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
        colour = palette[d.fabricIdx] ?? "currentColor",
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
    ["defs", {}, [["clipPath", { id: "chartPlot" }, [["rect", { x: L, y: T, width: w, height: h }]]]]],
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
  return { shapes, screen, packed, plot, rays: rays.join("") };
}
