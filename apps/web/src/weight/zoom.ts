import type { WeightChart } from "@cj/schema";
import type { View } from "./draw.ts";
import { clamp, fold } from "./draw.ts";
import type { BagRecord } from "./place.ts";
import { length } from "./place.ts";

const MAX = 16;
const STEP = 1.5;
const TOUCHES = ["touchmove", "touchend", "touchcancel"] as const;

/** A place on the screen, as an event gives it. */
type Spot = Pick<MouseEvent, "clientX" | "clientY">;
export const apart = (a: Spot, b: Spot) => length(a.clientX - b.clientX, a.clientY - b.clientY);

/** A place in the drawing, as shares of the plot from its left and top. */
type Point = readonly [x: number, y: number];

/** The line of buttons in the page. */
export type Bar = readonly [
  out: HTMLButtonElement,
  more: HTMLButtonElement,
  reset: HTMLButtonElement,
  fit: HTMLButtonElement,
  compare: HTMLButtonElement,
  pan: HTMLElement,
];

/**
 * The zoom buttons, gestures and keys of the drawing in `svg`. `details` can lie over the foot of the window.
 * `draw` draws a frame of a movement.
 */
export function zoomable(
  svg: SVGSVGElement,
  bar: HTMLElement,
  scale: WeightChart["scale"],
  details: () => HTMLElement,
  draw: (moving: true) => Promise<void>,
) {
  const { x0, dx, low, dy } = scale;
  const view: View = { x: 0, y: 0, kx: 1, ky: 1 };
  let grab: PointerEvent | undefined,
    dragged = false;
  const on = () => view.kx * view.ky > 1;

  const look = (kx: number, ky: number, left: number, top: number) => {
    Object.assign(view, { kx, ky, x: clamp(left, 0, 1 - 1 / kx), y: clamp(top, 0, 1 - 1 / ky) });
    void draw(true);
    // After `draw` has read the chart's size, so the browser restyles once for both.
    sync();
  };
  /** Zooms by `by` and brings what is at `from` to `to`. */
  const move = (by: number, from: Point, to = from) => {
    const kx = clamp(view.kx * by, 1, MAX),
      ky = clamp(view.ky * by, 1, MAX);
    look(kx, ky, view.x + from[0] / view.kx - to[0] / kx, view.y + from[1] / view.ky - to[1] / ky);
  };
  /** A place on the screen, inside the margins `draw` leaves for the axes. */
  const point = ({ clientX: x, clientY: y }: Spot): Point => {
    // Not the chart's own box, which a pinch stretches.
    const r = (svg.parentNode as HTMLElement).getBoundingClientRect();
    return [(x - r.x - 43) / (r.width - 60), (y - r.y - 25) / (r.height - 60)];
  };
  /** Zooms about the middle of the part on screen, as the chart is taller than most windows. */
  const step = (by: number) => {
    const r = svg.getBoundingClientRect();
    move(by, point({ clientX: r.x + r.width / 2, clientY: (Math.max(r.y, 0) + Math.min(r.bottom, innerHeight)) / 2 }));
  };
  /** Brings `list` to the middle, by default as close as leaves room for its names. */
  const show = (list: BagRecord[], keep?: true) => {
    if (!list.length) return;
    const middle = (ends: number[], start: number, length: number) => {
      const a = (Math.min(...ends) - start) / length,
        b = (Math.max(...ends) - start) / length;
      return [(a + b) / 2, b - a] as const;
    };
    const litres = list.flatMap((b) => [b.minL, b.maxL].map((l) => fold(l, scale))),
      [x, w] = middle(litres, x0, dx),
      [y, h] = middle(
        list.flatMap((b) => [b.minG, b.maxG]),
        low,
        dy,
      ),
      // The chart is taller than most windows: several bags take no more of it than shows at once.
      shown = list.length > 1 ? Math.min(1, (innerHeight - bar.offsetHeight) / svg.clientHeight) : 1,
      kx = keep ? view.kx : clamp(0.55 / w, 1, 8),
      ky = keep ? view.ky : clamp((0.8 * shown) / h, 1, 8);
    look(kx, ky, x - 0.5 / kx, 1 - y - 0.5 / ky);
    if (keep) return;
    // The page moves by the least that puts the bags between the buttons, held at the top of the window, and its foot or
    // the details over it, with 28 px for a name above or below its mark. The highest bag wins. Measured only now, as
    // the zoom can bring out the arrows.
    const chart = svg.getBoundingClientRect(),
      buttons = bar.getBoundingClientRect(),
      at = (share: number) => chart.y + 25 + (share - view.y) * view.ky * (chart.height - 60),
      top = Math.max(buttons.bottom, pan.getBoundingClientRect().bottom) - buttons.y + 28,
      over = details(),
      foot = innerHeight - (getComputedStyle(over).position === "fixed" ? over.offsetHeight : 0) - 28,
      by = Math.min(Math.max(0, at(1 - y + h / 2) - foot), at(1 - y - h / 2) - top);
    // Further up than the buttons' own place, they would move with the chart.
    scrollBy(0, Math.max(by, Math.min(0, chart.y - buttons.height)));
  };

  /** The buttons by the key that presses each. */
  const keys: Record<string, HTMLButtonElement> = {};
  const [out, more, reset, , , pan] = bar.children as unknown as Bar;
  const button = (b: HTMLButtonElement, key: string, act: () => void) => {
    b.onclick = () => b.ariaDisabled !== "true" && act();
    keys[key] = b;
  };
  button(out, "-", () => step(1 / STEP));
  button(more, "=", () => step(STEP));
  button(more, "+", () => step(STEP));
  button(reset, "0", () => step(0));
  for (const [i, name, x, y] of [
    [0, "Left", 1, 0],
    [1, "Up", 0, 1],
    [2, "Down", 0, -1],
    [3, "Right", -1, 0],
  ] as const)
    button(pan.children[i] as HTMLButtonElement, `Arrow${name}`, () => move(1, [0, 0], [x / 5, y / 5]));
  const sync = () => {
    out.ariaDisabled = reset.ariaDisabled = String(!on());
    more.ariaDisabled = String(view.kx * view.ky >= MAX * MAX);
    if (!on() && pan.contains(document.activeElement)) reset.focus();
    pan.hidden = !on();
  };
  sync();

  // Not a tab stop: the buttons do all that its keys do. A click on the chart still lets the keys move it.
  svg.tabIndex = -1;
  svg.onkeydown = bar.onkeydown = (e) => {
    const b = keys[e.key];
    if (!b || e.ctrlKey || e.metaKey || e.altKey || (b.parentNode === pan && !on())) return;
    e.preventDefault();
    b.click();
  };
  svg.onwheel = (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    move(Math.exp(clamp(e.deltaY * -0.01, -0.4, 0.4)), point(e));
  };

  svg.onpointerdown = (e) => {
    dragged = false;
    if (e.pointerType !== "touch" && !e.button) grab = e;
  };
  svg.addEventListener("pointermove", (e) => {
    // A press that opened a menu sends no pointerup.
    if (e.pointerId !== grab?.pointerId || !e.buttons) return;
    if (on() && (dragged || apart(e, grab) > 4)) {
      dragged = true;
      move(1, point(grab), point(e));
      grab = e;
    }
  });

  // On the window, as a mouse can be let go outside the chart.
  addEventListener("pointerup", () => {
    grab = undefined;
  });

  /** The middle of the fingers that came down on the chart, and how far apart they are, if there are just two. */
  const grip = ({ touches }: TouchEvent): (Spot & { gap: number }) | undefined => {
    const [a, b, more] = [...touches].filter((t) => svg.contains(t.target as Node));
    if (a && b && !more)
      return { clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2, gap: apart(a, b) || 1 };
  };
  svg.ontouchstart = (start) => {
    const from = grip(start);
    // Too late to stop once the first finger is scrolling the page.
    if (!from || !start.cancelable) return;
    dragged = true;
    const was = { ...view },
      at = point(from),
      { style } = svg;
    // Keep the plot connected so the marks under the fingers keep receiving their events.
    const follow = (e: TouchEvent) => {
      const now = grip(e);
      e.preventDefault();
      if (now) {
        Object.assign(view, was);
        move(now.gap / from.gap, at, point(now));
        style.scale = `${view.kx / was.kx} ${view.ky / was.ky}`;
        style.translate = `${(was.x - view.x) * view.kx * (svg.clientWidth - 60)}px ${(was.y - view.y) * view.ky * (svg.clientHeight - 60)}px`;
      } else {
        for (const type of TOUCHES) svg.removeEventListener(type, follow);
        style.scale = style.translate = "";
        void draw(true);
      }
    };
    style.scale = "1";
    follow(start);
    for (const type of TOUCHES) svg.addEventListener(type, follow);
  };

  return {
    view,
    on,
    show,
    point,
    move,
    /** Whether the last press moved the chart, so its click picks nothing. */
    dragged: () => dragged,
  };
}
