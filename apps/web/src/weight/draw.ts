import type { WeightChart } from "@cj/schema";
import { GRAMS_PER_POUND } from "../scripts/units.ts";
import type { BagRecord, Box, Caption, ScreenBag } from "./place.ts";
import { boxesHit, layoutScreenBags, length, wrapTwoLines } from "./place.ts";

// Rounded up to tenths of a pixel, measured in Archivo 700 at 12px, starting at space.
// The external still image can fall back to the device sans-serif.
// Each width is a character's code less 8: as a list of numbers they are 90 B more of the chart's script.
const advances =
  " -?PK}d'449U-0-,PPPPPPPPPP11UUUR\u0081__aaZSic-Q`OqchZh`ZUb\\|]\\W2,2UG$NQMQO/QQ((M(sQRQQ6K2QJhMJG8'8U";

export const measureName = (name: string) =>
  [...name].reduce((w, c) => w + (advances.charCodeAt(c.charCodeAt(0) - 32) || 128) - 8, 0) / 10;

export type Shape = [string, Record<string, string | number>, (Shape[] | string)?];
export const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
/** Positions inside the strip interpolate only for the moving viewport edges. */
export const fold = (v: number, { from, to, skip }: WeightChart["scale"]) =>
  v - skip * clamp((v - from) / (to - from), 0, 1);
export function records(models: WeightChart["models"]): BagRecord[] {
  return models.map(([slug, fullName, shortName, classIdx, pts, volume, level, ...sizes], idx) => {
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
      volume,
      level,
      sizes,
      minG: Math.min(...gs),
      maxG: Math.max(...gs),
      minL: Math.min(...ls),
      maxL: Math.max(...ls),
    };
  });
}
export type Labels = WeightChart["phone"];

/** The part of the chart in view: its left and top edges as shares of the whole, and the zoom each way. */
export interface View {
  x: number;
  y: number;
  kx: number;
  ky: number;
}
const WHOLE: View = { x: 0, y: 0, kx: 1, ky: 1 };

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
  saved: Labels | undefined,
  scale: WeightChart["scale"],
  view = WHOLE,
  /** The only bags to name, by index. */
  named?: ReadonlySet<number>,
  axesOnly = false,
  /** Whether the saved names are another view's, so only those still clear of everything here stay. */
  moved = false,
) {
  const paper = dark ? "#15202b" : "#fff",
    palette = dark ? scale.night : scale.light;
  const zoomed = view.kx * view.ky > 1;
  const dx = scale.dx / view.kx,
    dy = scale.dy / view.ky,
    x0 = scale.x0 + view.x * scale.dx,
    low = scale.low + (1 - view.y - 1 / view.ky) * scale.dy;
  const L = 43,
    T = 25,
    R = W - 17,
    B = H - 35,
    w = R - L,
    h = B - T;
  const X = (l: number) => L + (w * (fold(l, scale) - x0)) / dx,
    Y = (g: number) => T + h * (1 - (g - low) / dy);
  const plot = { left: L, top: T, right: R, bottom: B, width: w };
  let grid = "";
  const axes: Shape[] = [];
  const step = (n: number) => scale.steps.find((k) => k >= n) ?? 100,
    // Closer where a break has taken part of a phone's width.
    sx = step((dx * (w > 500 ? 64 : scale.skip ? 35 : 37)) / w),
    u = imperial ? GRAMS_PER_POUND : 1,
    sy = view.ky > 1 ? step((dy * 60) / h / u) : imperial ? scale.pounds : scale.grams;
  const { from: a, to: b, skip, beside } = scale;
  const real = (v: number) => v + skip * clamp((v - a) / (b - a - skip), 0, 1);
  const edge = real(x0 + dx),
    start = X(a),
    end = X(b),
    mid = (start + end) / 2;
  const strip = skip && start < R && end > L;
  const notice = `${a}–${b} L omitted`;
  /** The two slashes of the break, on the axis and on each bar it cuts. */
  const slashes = (y: number): Shape => [
    "path",
    { d: `M${mid - 5} ${y + 6}l5 -12m0 12l5 -12`, stroke: "currentColor", "stroke-width": 2 },
  ];
  if (strip && mid > L && mid < R) axes.push(slashes(B + 11));
  /** Where a volume's figure stands: under its line, and clear of the break's slashes. */
  const figure = (l: number) => {
    const clear = 7 + measureName(String(l)) / 2;
    return skip ? (l > a ? Math.max(X(l), mid + clear) : Math.min(X(l), mid - clear)) : X(l);
  };
  // The volumes beside the break come first, and no other is near enough to crowd them or to look like one of them.
  const litres = [...beside];
  for (let l = 0; l <= edge; l += sx)
    if (
      !beside.some(
        (v, i) =>
          (i ? l > a && l < v : l > v && l < b) || 2 * Math.abs(v - l) <= sx || Math.abs(figure(v) - figure(l)) < 24,
      )
    )
      litres.push(l);
  for (const l of litres) {
    const x = X(l);
    if (x < L || x > R) continue;
    grid += `M${x} ${T}V${B}`;
    axes.push(txt(figure(l), B + 18, +l.toFixed(2)));
  }
  for (let g = 0; g <= (dy + low) / u; g += sy) {
    const y = Y(g * u);
    if (y < T || y > B) continue;
    grid += strip ? `M${L} ${y}H${Math.max(L, start)}M${Math.min(R, end)} ${y}H${R}` : `M${L} ${y}H${R}`;
    axes.push(txt(L - 7, y + 4, +g.toFixed(2), "end"));
  }

  const axis: Shape = [
    "g",
    { fill: "currentColor", "font-size": 11 },
    [
      txt(L - 7, 14, imperial ? "lb" : "g", "end"),
      txt(R, H - 3, "L"),
      ...axes,
      ["path", { class: "grid", d: grid, stroke: "currentColor", opacity: 0.1 }],
    ],
  ];
  if (axesOnly) return { shapes: [axis], plot, screen: [], packed: [], unplaced: [], seen: "" };
  const screen = layoutScreenBags(bags, active, X, Y, w < 500).filter(
    (s) => s.yBot > T && s.yTop < B && s.dots.some((d) => d.x > L) && s.dots.some((d) => d.x < R),
  );
  const caps: Caption[] = [],
    guides: Shape[] = [],
    ticks: Shape[] = [];
  const band: Caption = { x: start, y: T, w: end - start, h };
  /** Whether a bar runs across the strip. */
  const crosses = ({ x, w }: Box) => strip && x < start && x + w > start;
  if (strip) caps.push(band);
  const guidesForUnit = imperial ? scale.imperial : scale.metric;
  const { rates } = guidesForUnit;
  const inks = dark ? guidesForUnit.night : guidesForUnit.day;
  const slopes = rates.map((v) => (imperial ? u / v : v));
  const unplaced: number[] = [];
  function caption(x: number, y: number, k: number) {
    // Keep horizontal placements first. Where the fan narrows, turn the caption about the
    // same centre (18 left and 4 up from its anchor) and try either side of its line.
    for (const vertical of [false, true]) {
      for (const shift of vertical ? [0, 2, -2, 4, -4, 8] : [0, 4, 8, 12, 16, 20, 24, 28, 32, -1]) {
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
                b.bars.some((bar) => boxesHit(bar, box)) ||
                (Math.abs(b.x - ax + half) < (vertical ? 16 : shift ? 28 : 34) &&
                  b.yTop < box.y + box.h + 5 &&
                  b.yBot > box.y - 7),
            )
          )
            continue;
          return { ax, ay, box, vertical };
        }
      }
    }
    // Beyond a break another visible portion of the same guide may still be useful.
    unplaced.push(k);
    return null;
  }
  const far = scale.x0 + scale.dx + skip;
  for (const [index, k] of slopes.entries()) {
    const limit = skip && start > L && Y(a * k) < B ? Math.min(edge, a) : edge;
    // A line crossing the view only inside the strip has nothing to label.
    if (skip && limit > a && (edge <= b || Y(b * k) < T)) continue;
    const x = Math.min(R, X((low + dy) / k), skip ? X(limit) : R),
      y = Math.max(T, Y(limit * k));
    if (x < L || y > B) continue;
    const at = caption(x, y, k);
    if (!at && !skip) continue;
    guides.push([
      "path",
      {
        class: "ray",
        d: skip
          ? `M${X(0)} ${Y(0)}L${start} ${Y(a * k)} M${end} ${Y(b * k)}L${X(far)} ${Y(far * k)}`
          : `M${X(0)} ${Y(0)}L${x} ${y}`,
        color: inks[index] ?? "currentColor",
        stroke: "currentColor",
        "stroke-dasharray": "5 5",
        opacity: ".55",
      },
    ]);
    if (!at) continue;
    const { ax, ay, box, vertical } = at;
    const tick = txt(ax, ay, rates[index] + (imperial ? " L/lb" : " g/L"), vertical ? "middle" : "end");
    if (vertical) Object.assign(tick[1], { "writing-mode": "vertical-rl", dx: -18, dy: -4 });
    ticks.push(tick);
    caps.push(box);
  }

  if (strip) {
    // The strip's caption goes down past the bars that cross it, and is left out where they leave it no room: the axis and
    // the chart's description say the same. Names and pointers keep off it: below it, the strip is as free as the rest.
    const ys = screen.flatMap((s) => s.bars.filter(crosses).map((bar) => bar.y));
    while (ys.some((y) => y > band.y + 8 && y < band.y + 126)) band.y += 8;
    band.h = 124;
    band.solid = true;
    const at = band.y + 68;
    guides.push(
      ["rect", { x: start, y: T, width: end - start, height: h, fill: "currentColor", opacity: 0.05 }],
      [
        "g",
        { "font-size": 10 },
        at < B - 50
          ? [["text", { x: mid, y: at, "text-anchor": "middle", transform: `rotate(-90 ${mid} ${at})`, dy: 3 }, notice]]
          : [],
      ],
      [
        "path",
        { d: `M${start} ${T}v${h}M${end} ${T}v${h}`, stroke: "currentColor", opacity: 0.48, "stroke-dasharray": "3 3" },
      ],
    );
  }
  const tenths = (x = 0) => Math.round(10 * x);
  // A name's place is kept from its bag's first mark, so a saved one moves with its bag.
  const mark = (s?: ScreenBag) => [tenths(s?.dots[0]?.x), tenths(s?.dots[0]?.y)] as const;
  const linesOf = (b: BagRecord, wrap: boolean) => (wrap && wrapTwoLines(b.shortName)) || [b.shortName];
  const taken: Box[] = [];
  /** Whether a name from another view, with its pointer, is clear of the other bags, the captions and the names kept so far. */
  const clears = ([i, x, y, align, wrap, leader]: Labels[number]) => {
    const own = screen.find((s) => s.bag.idx === i);
    if (!own?.active || (named?.size && !named.has(i))) return false;
    const [a, b] = mark(own),
      lines = linesOf(own.bag, wrap),
      w = Math.max(...lines.map(measureName));
    const boxes = [
      {
        x: (x + a) / 10 - { left: 0, right: w, center: w / 2 }[align],
        y: (y + b) / 10 - 10,
        w,
        h: 15 * lines.length - 2,
      },
    ];
    if (leader) {
      // A dot every 2 px or so stands for the pointer.
      const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = leader.map((n, j) => (n + (j % 2 ? b : a)) / 10),
        dots = Math.ceil(length(x2 - x1, y2 - y1) / 2);
      for (let n = 0; n <= dots; n++)
        boxes.push({ x: x1 + ((x2 - x1) * n) / dots, y: y1 + ((y2 - y1) * n) / dots, w: 0, h: 0 });
    }
    const others = [
      ...taken,
      ...caps.filter((c) => c !== band),
      ...screen
        .filter((s) => s.active && s !== own)
        .flatMap((s) => [...s.bars, ...s.dots.map(({ x, y, r }) => ({ x: x - r, y: y - r, w: 2 * r, h: 2 * r }))]),
    ];
    if (boxes.some((box) => others.some((other) => boxesHit(box, other)))) return false;
    taken.push(...boxes);
    return true;
  };
  const packed =
    (moved ? saved?.filter(clears) : saved) ??
    (
      await (
        await import("./names.ts")
      ).placeLabels(
        named?.size ? screen.filter((s) => named.has(s.bag.idx)) : screen,
        plot,
        caps,
        measureName,
        pause,
        zoomed,
        { boxesHit, wrapTwoLines },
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
    const { bag: b } = s,
      i = b.idx,
      l = packed.find((l) => l[0] === i),
      at = mark(s),
      p = l?.[5]?.map((n, j) => (n + (at[j % 2] ?? 0)) / 10);
    const a: Shape[] = [];
    // A bar stops at each side of the break, with slashes between: its length there says nothing.
    s.parts = s.bars.flatMap((bar) =>
      crosses(bar)
        ? [
            { ...bar, w: start - bar.x },
            { ...bar, x: end, w: bar.x + bar.w - end },
          ]
        : [bar],
    );
    for (const { x, y, w, h } of s.parts) {
      if (x === end) a.push(slashes(y + h / 2));
      // Its rounded end is 3 px past the plot, which clips it: a flat end shows that the bar goes on.
      const from = Math.max(x, L - 3),
        width = Math.min(w - (from - x), R + 3 - from);
      if (width < 0) continue;
      a.push([
        "rect",
        {
          class: "range-bar",
          x: from,
          y,
          width,
          height: h,
          rx: 2,
          stroke: "currentColor",
          fill: "currentColor",
          "fill-opacity": 0.12,
          "stroke-opacity": 0.85,
        },
      ]);
    }
    // The slashes are part of the bar for a reader's pointer.
    for (const bar of s.bars) if (crosses(bar)) s.parts.push({ x: mid - 5, y: bar.y + bar.h / 2 - 6, w: 10, h: 12 });
    if (p) a.push(["path", { class: "leader", d: `M${p[0]} ${p[1]}L${p[2]} ${p[3]}`, stroke: "currentColor" }]);
    for (const d of s.dots.toReversed()) {
      // No part of the largest mark shows from here.
      if (d.x < L - 7 || d.x > R + 7) continue;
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
      linesOf(b, wrap).forEach((line, j) => {
        a.push(
          txt(
            (x + at[0]) / 10,
            // Lines are 15 px tall. The hair between them keeps a browser's rounding from making them overlap.
            (y + at[1]) / 10 + j * 15.05,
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
  /** An end of the view inside the omitted part is spoken as `side`, the end of the part that shows. */
  const shown = (v: number, side: number) => (strip && v > a && v < b ? side : v);
  const seen = `Bags in view: ${screen.filter((s) => s.active).length}, ${range(shown(real(x0), b), shown(edge, a))} L${strip ? `, ${notice}` : ""}, ${range(low / u, (low + dy) / u)} ${imperial ? "lb" : "g"}`;
  return { shapes, screen, packed, plot, unplaced, seen };
}
