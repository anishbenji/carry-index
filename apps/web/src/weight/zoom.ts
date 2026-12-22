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

/**
 * The zoom buttons, gestures and keys of the drawing in `svg`. `draw(true)` draws a frame of a movement. `draw()` places
 * the names again and resolves to what is in view, or to nothing where a later drawing overtook it.
 */
export function zoomable(
  svg: SVGSVGElement,
  bar: HTMLElement,
  said: HTMLElement,
  { x0, dx, low, dy }: ReturnType<typeof extent>,
  draw: (moving?: true) => Promise<string | undefined>,
) {
  const view: View = { x: 0, y: 0, kx: 1, ky: 1 };
  let frame = 0,
    timer = 0,
    grab: PointerEvent | undefined,
    dragged = false;
  const on = () => view.kx * view.ky > 1;

  const look = (kx: number, ky: number, left: number, top: number) => {
    const x = clamp(left, 0, 1 - 1 / kx),
      y = clamp(top, 0, 1 - 1 / ky);
    Object.assign(view, { kx, ky, x, y });
    svg.ariaBusy = "true";
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    frame = requestAnimationFrame(() => {
      void draw(true);
      // After `draw` has read the chart's size, so the browser restyles once for both.
      sync();
      timer = window.setTimeout(async () => {
        const seen = await draw();
        if (seen) said.textContent = seen;
      }, PAUSE);
    });
  };
  /** Zooms by `by` and brings what is at `from` to `to`. */
  const move = (by: number, from: Point, to = from) => {
    const kx = clamp(view.kx * by, 1, MAX),
      ky = clamp(view.ky * by, 1, MAX);
    look(kx, ky, view.x + from[0] / view.kx - to[0] / kx, view.y + from[1] / view.ky - to[1] / ky);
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

  /** The buttons by the key that presses each. */
  const keys: Record<string, HTMLButtonElement> = {};
  const button = (to: HTMLElement, key: string, text: string, label: string, act: () => void) => {
    const b = add(to, "button", text);
    b.ariaLabel = label;
    b.onclick = () => b.ariaDisabled !== "true" && act();
    keys[key] = b;
    return b;
  };
  const out = button(bar, "-", "−", "Zoom out", () => step(1 / STEP)),
    more = button(bar, "+", "+", "Zoom in", () => step(STEP)),
    reset = button(bar, "0", "Reset", "Reset zoom", () => step(0)),
    pan = add(bar, "div");
  keys["="] = more;
  for (const [name, text, x, y] of [
    ["Left", "←", 1, 0],
    ["Up", "↑", 0, 1],
    ["Down", "↓", 0, -1],
    ["Right", "→", -1, 0],
  ] as const)
    button(pan, `Arrow${name}`, text, `Move ${name.toLowerCase()}`, () => move(1, [0, 0], [x / 5, y / 5]));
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
    move(Math.exp(clamp(e.deltaY * -0.01, -0.4, 0.4)), point(e.clientX, e.clientY));
  };

  svg.onpointerdown = (e) => {
    dragged = false;
    if (e.pointerType !== "touch" && !e.button) grab = e;
  };
  svg.addEventListener("pointermove", (e) => {
    if (e.pointerId !== grab?.pointerId) return;
    // A mouse released outside the chart sends no pointerup here.
    if (!e.buttons) grab = undefined;
    else if (on() && (dragged || Math.hypot(e.clientX - grab.clientX, e.clientY - grab.clientY) > 4)) {
      dragged = true;
      svg.setPointerCapture(e.pointerId);
      move(1, point(grab.clientX, grab.clientY), point(e.clientX, e.clientY));
      grab = e;
    }
  });

  // One finger always scrolls the page, zoomed or not. Two move and pinch the chart.
  svg.style.touchAction = "pan-x pan-y";
  /** The middle of two fingers, and how far apart they are. */
  const grip = ({ touches: [a, b] }: TouchEvent) =>
    a &&
    b &&
    ([
      point((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2),
      Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1,
    ] as const);
  let held: ReturnType<typeof grip>;
  const pinch = (e: TouchEvent) => {
    const now = grip(e);
    if (!now || !held) return;
    e.preventDefault();
    move(now[1] / held[1], held[0], now[0]);
    held = now;
  };
  svg.ontouchstart = (e) => {
    // Too late to stop once the first finger is scrolling the page.
    held = e.cancelable ? grip(e) : undefined;
    if (!held) return;
    e.preventDefault();
    // A redraw removes the mark under a finger, whose later touches then reach that mark alone.
    for (const { target } of e.touches) (target as SVGElement).ontouchmove = pinch;
  };

  return {
    view,
    on,
    pan,
    show,
    /** Whether a tap is in the plot, not on the axes, where marks a zoom has pushed out of view still lie. */
    inside: (e: MouseEvent) => point(e.clientX, e.clientY).every((n) => n >= 0 && n <= 1),
    at: (by: number, x: number, y: number) => move(by, point(x, y)),
    /** Whether the last press moved the chart, so its click picks nothing. */
    dragged: () => dragged,
  };
}
