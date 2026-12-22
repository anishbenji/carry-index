import { add } from "../scripts/verified-asset.ts";
import type { extent, View } from "./draw.ts";
import { clamp } from "./draw.ts";
import type { BagRecord } from "./place.ts";

const MAX = 16;
const STEP = 1.5;
/** How long after the last movement names are placed again. */
const PAUSE = 110;

/** A place in the drawing, as shares of the plot from its left and top. */
type Point = readonly [x: number, y: number];

/** The zoom buttons, gestures and keys of the drawing in `svg`. `draw(true)` draws a frame of a movement. */
export function zoomable(
  svg: SVGSVGElement,
  bar: HTMLElement,
  said: HTMLElement,
  { x0, dx, low, dy }: ReturnType<typeof extent>,
  draw: (moving?: true) => Promise<void>,
) {
  const view: View = { x: 0, y: 0, kx: 1, ky: 1 };
  const fingers = new Map<number, PointerEvent>();
  let frame = 0,
    timer = 0,
    dragged = false;
  const on = () => view.kx * view.ky > 1;
  const litres = (share: number) => Number((x0 + share * dx).toFixed(1));

  const look = (kx: number, ky: number, x: number, y: number, wait = 0) => {
    Object.assign(view, { kx, ky, x: clamp(x, 0, 1 - 1 / kx), y: clamp(y, 0, 1 - 1 / ky) });
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    frame = requestAnimationFrame(() => {
      void draw(true);
      // After `draw` has read the chart's size, so the browser restyles once for both.
      sync();
      timer = window.setTimeout(async () => {
        await draw();
        said.textContent = `Bags in view: ${svg.querySelectorAll("[data-point]:not([data-dim])").length}, from ${litres(view.x)} to ${litres(view.x + 1 / view.kx)} L`;
      }, wait);
    });
  };
  /** Zooms by `by` and brings what is at `from` to `to`. */
  const move = (by: number, from: Point, to = from, wait?: number) => {
    const kx = clamp(view.kx * by, 1, MAX),
      ky = clamp(view.ky * by, 1, MAX);
    look(kx, ky, view.x + from[0] / view.kx - to[0] / kx, view.y + from[1] / view.ky - to[1] / ky, wait);
  };
  /** A place on the screen, inside the margins `draw` leaves for the axes. */
  const point = (x: number, y: number): Point => {
    const r = svg.getBoundingClientRect();
    return [(x - r.x - 43) / (r.width - 60), (y - r.y - 25) / (r.height - 60)];
  };
  /** Zooms about the middle of the part on screen, as the chart is taller than most windows. */
  const step = (by: number) => {
    const r = svg.getBoundingClientRect();
    move(by, point(r.x + r.width / 2, (Math.max(r.y, 0) + Math.min(r.bottom, innerHeight)) / 2));
  };
  /** Brings `list` to the middle, by default as close as leaves room for its names. */
  const show = (list: BagRecord[], keep?: true) => {
    if (!list.length) return;
    const middle = (from: "minL" | "minG", to: "maxL" | "maxG", start: number, length: number) => {
      const a = (Math.min(...list.map((b) => b[from])) - start) / length,
        b = (Math.max(...list.map((b) => b[to])) - start) / length;
      return [(a + b) / 2, b - a] as const;
    };
    const [x, w] = middle("minL", "maxL", x0, dx),
      [y, h] = middle("minG", "maxG", low, dy),
      kx = keep ? view.kx : clamp(0.55 / w, 1, 8),
      ky = keep ? view.ky : clamp(0.8 / h, 1, 8);
    look(kx, ky, x - 0.5 / kx, 1 - y - 0.5 / ky);
  };

  const button = (text: string, label: string, by: number) => {
    const b = add(bar, "button", text);
    b.ariaLabel = label;
    b.onclick = () => step(by);
    return b;
  };
  const out = button("−", "Zoom out", 1 / STEP);
  button("+", "Zoom in", STEP);
  const reset = button("Reset", "Reset zoom", 0);
  const sync = () => {
    // One finger scrolls the page past the whole chart, and moves a zoomed one. Two always reach the script.
    svg.style.touchAction = on() ? "none" : "pan-x pan-y";
    out.ariaDisabled = reset.ariaDisabled = String(!on());
  };
  sync();

  svg.tabIndex = 0;
  svg.onkeydown = bar.onkeydown = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const by = { "+": STEP, "=": STEP, "-": 1 / STEP, "0": 0 }[e.key],
      side = ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"].indexOf(e.key);
    if (by !== undefined) step(by);
    else if (side >= 0 && on()) {
      e.preventDefault();
      const by = side < 2 ? -0.1 : 0.1;
      move(1, [0, 0], side % 2 ? [0, by] : [by, 0], PAUSE);
    }
  };
  svg.onwheel = (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    move(Math.exp(clamp(e.deltaY * -0.01, -0.4, 0.4)), point(e.clientX, e.clientY), undefined, PAUSE);
  };

  /** The middle of the fingers, and how far apart they are. */
  const grip = () => {
    const [a, b = a] = [...fingers.values()] as [PointerEvent, PointerEvent?];
    return [
      point((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2),
      Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1,
    ] as const;
  };
  svg.onpointerdown = (e) => {
    if (e.button) return;
    // A redraw can remove the mark a finger is on, and then its pointerup never arrives here.
    if (e.isPrimary) {
      fingers.clear();
      dragged = false;
    }
    fingers.set(e.pointerId, e);
  };
  svg.addEventListener("pointermove", (e) => {
    const was = fingers.get(e.pointerId);
    // A mouse released outside the chart sends no pointerup here.
    if (!e.buttons) fingers.clear();
    if (!was || !e.buttons) return;
    if (fingers.size < 2 && !(on() && (dragged || Math.hypot(e.clientX - was.clientX, e.clientY - was.clientY) > 4)))
      return;
    dragged = true;
    // Redrawing removes the mark a finger landed on, so the drawing itself follows the fingers.
    for (const id of fingers.keys()) svg.setPointerCapture(id);
    const [from, apart] = grip();
    fingers.set(e.pointerId, e);
    const [to, now] = grip();
    move(now / apart, from, to, PAUSE);
  });
  svg.onpointerup = svg.onpointercancel = (e) => fingers.delete(e.pointerId);
  // Without this Safari can scroll the page during a pinch.
  svg.ontouchstart = (e) => {
    if (e.touches.length > 1) e.preventDefault();
  };

  return {
    view,
    on,
    show,
    at: (by: number, x: number, y: number) => move(by, point(x, y)),
    /** Whether the last press moved the chart, so its click picks nothing. */
    dragged: () => dragged,
  };
}
