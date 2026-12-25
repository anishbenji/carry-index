import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootScript } from "../src/scripts/boot.ts";
import { initBootedListingControls } from "../src/scripts/controls-dom.ts";
import { blockStorage } from "./shipped-controls.ts";

function listing(
  options: {
    js?: string;
    state?: unknown;
    scrollY?: number;
    tops?: Record<string, number>;
    focused?: string;
    pressed?: boolean;
    touched?: boolean;
    wheeled?: boolean;
    later?: boolean;
    search?: string;
  } = {},
) {
  const doc = new DOMParser().parseFromString(
    `<!DOCTYPE html><html><body><main><section id="packs" data-facet-list="backpacks">
      <article class="card" id="bag-a"><a href="/a">A</a></article><article class="card" id="bag-b"></article>
    </section></main></body></html>`,
    "text/html",
  );
  const tops: Record<string, number> = { packs: -900, "bag-a": -800, "bag-b": 100, ...options.tops };
  const reads = vi.fn();
  for (const el of doc.querySelectorAll<HTMLElement>("section, .card")) {
    el.getBoundingClientRect = () => {
      reads();
      return { top: tops[el.id] ?? 0, bottom: (tops[el.id] ?? 0) + 500 } as DOMRect;
    };
  }
  doc.documentElement.dataset.js = options.js ?? "1";
  if (options.touched) doc.documentElement.dataset.t = "1";
  if (options.wheeled) doc.documentElement.dataset.w = "1";
  doc.querySelector("#packs")?.toggleAttribute("data-later", options.later ?? false);
  Object.defineProperty(doc.documentElement, "scrollHeight", { value: 20_000 });
  const focused = options.focused ? doc.querySelector(options.focused) : doc.body;
  Object.defineProperty(doc, "activeElement", { value: focused });
  let frames: FrameRequestCallback[] = [];
  const history: { state: unknown; replaceState: (state: unknown) => void } = {
    state: options.state ?? null,
    replaceState: vi.fn((state: unknown) => {
      history.state = state;
    }),
  };
  const view = Object.assign(new EventTarget(), {
    history,
    innerHeight: 800,
    scrollY: options.scrollY ?? 0,
    scrollBy: vi.fn(),
    navigator: { userActivation: { hasBeenActive: options.pressed ?? false } },
    matchMedia: () => new EventTarget(),
    location: { search: options.search ?? "" },
    requestAnimationFrame: (cb: FrameRequestCallback) => frames.push(cb),
  });
  Object.defineProperty(doc, "defaultView", { value: view });
  blockStorage("localStorage", "sessionStorage");
  initBootedListingControls(doc);
  const runFrames = () => {
    for (let i = 0; i < 2; i++) {
      const now = frames;
      frames = [];
      for (const cb of now) cb(0);
    }
  };
  return { doc, view, history, tops, reads, runFrames, js: () => doc.documentElement.dataset.js };
}

const HELD = "#place;bag-b;40.00;1200.00;";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("the reader's place is kept in the history entry", () => {
  it("is nothing on a fresh visit, which measures no card", () => {
    const { history, reads } = listing();
    vi.runAllTimers();
    expect(history.replaceState).not.toHaveBeenCalled();
    expect(reads).not.toHaveBeenCalled();
  });

  it("is the last card to start above the middle of the screen, once a scroll ends, and nothing back at the top", () => {
    const { doc, view, history, tops } = listing();
    view.scrollY = 1200.126;
    tops["bag-b"] = 40;
    doc.dispatchEvent(new Event("scrollend"));
    expect(history.state).toBe("#place;bag-b;40.00;1200.13;");
    tops["bag-b"] = 401;
    doc.dispatchEvent(new Event("scrollend"));
    expect(history.state).toBe("#place;bag-a;-800.00;1200.13;");
    view.scrollY = 0;
    doc.dispatchEvent(new Event("scrollend"));
    expect(history.state).toBeNull();
  });

  it("leaves out a card a filter hid", () => {
    const { doc, history } = listing({ scrollY: 500 });
    doc.querySelector("#bag-b")?.setAttribute("hidden", "");
    doc.dispatchEvent(new Event("scrollend"));
    expect(history.state).toBe("#place;bag-a;-800.00;500.00;");
  });

  it.each([true, false])("is empty until every card above has been drawn (event bubbles = %s)", (bubbles) => {
    const { doc, history } = listing({ scrollY: 500 });
    const inside = doc.querySelector<HTMLElement>("#bag-a a");
    if (inside) inside.checkVisibility = () => false;
    doc.dispatchEvent(new Event("scrollend"));
    expect(history.state).toBeNull();
    const change = (skipped: boolean) =>
      doc
        .querySelector("#bag-a")
        ?.dispatchEvent(Object.assign(new Event("contentvisibilityautostatechange", { bubbles }), { skipped }));
    change(true);
    doc.dispatchEvent(new Event("scrollend"));
    expect(history.state).toBeNull();
    change(false);
    doc.dispatchEvent(new Event("scrollend"));
    expect(history.state).toBe("#place;bag-b;100.00;500.00;");
  });

  it.each([
    { search: "?fabric=uhmwpe", state: "#place;bag-b;100.00;500.00;" },
    { search: "", state: null },
  ])("on a numbered list, needs no card above drawn once it is filtered: $search", ({ search, state }) => {
    const { doc, history } = listing({ scrollY: 500, later: true, search });
    const inside = doc.querySelector<HTMLElement>("#bag-a a");
    if (inside) inside.checkVisibility = () => false;
    doc.dispatchEvent(new Event("scrollend"));
    expect(history.state).toBe(state);
  });

  it.each(["click", "change", "resize", "scrollend"])("follows what a %s moves, a fifth of a second later", (type) => {
    const { view, history, tops } = listing({ scrollY: 500 });
    vi.runAllTimers();
    tops["bag-b"] = 60;
    view.dispatchEvent(new Event(type));
    vi.advanceTimersByTime(199);
    expect(history.state).toBe("#place;bag-b;100.00;500.00;");
    vi.advanceTimersByTime(1);
    expect(history.state).toBe("#place;bag-b;60.00;500.00;");
  });

  it("is left alone as the page is left or hidden, when writing it would hold up the page that follows", () => {
    const { doc, view, history, reads } = listing();
    vi.runAllTimers();
    view.scrollY = 500;
    Object.defineProperty(doc, "hidden", { value: true });
    doc.dispatchEvent(new Event("visibilitychange"));
    view.dispatchEvent(new Event("pagehide"));
    vi.runAllTimers();
    expect(history.replaceState).not.toHaveBeenCalled();
    expect(reads).not.toHaveBeenCalled();
  });

  it.each([{ page: 2 }, "a string", "#place;bag-b;", `x${HELD}`])("never replaces another state: %j", (state) => {
    const { doc, history } = listing({ scrollY: 500, state });
    doc.dispatchEvent(new Event("scrollend"));
    expect(history.state).toBe(state);
  });
});

describe("a return to a place", () => {
  it("scrolls the card back to where it was, then lets cards be skipped again", () => {
    const { view, js, runFrames, doc } = listing({ js: `1${HELD}`, state: HELD, scrollY: 1200 });
    expect(view.scrollBy).not.toHaveBeenCalled();
    expect(js()).toBe(`1${HELD}`);
    runFrames();
    expect(view.scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 60, behavior: "instant" });
    expect(js()).toBe("1");
    expect(doc.querySelector<HTMLElement>("#bag-b")?.style.contentVisibility).toBe("visible");
    expect(doc.querySelector<HTMLElement>("#bag-a")?.style.contentVisibility).toBeFalsy();
  });

  it("is found at the end of a page now shorter than the place", () => {
    const { view, runFrames } = listing({ js: "1#place;bag-b;40.00;30000.00;", scrollY: 19_200 });
    runFrames();
    expect(view.scrollBy).toHaveBeenCalled();
  });

  it.each([
    ["on a large list, from where the browser put the page by an element", { scrollY: 1137, later: true }],
    ["after a wheel that did not scroll the page", { scrollY: 1200, wheeled: true }],
  ])("scrolls the card back %s", (_, options) => {
    const { view, runFrames } = listing({ js: `1${HELD}`, ...options });
    runFrames();
    expect(view.scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 60, behavior: "instant" });
  });

  it("leaves the page where it is when the reader acts between the controls running and the scroll", () => {
    const { view, js, runFrames } = listing({ js: `1${HELD}`, state: HELD, scrollY: 1200 });
    view.navigator.userActivation.hasBeenActive = true;
    runFrames();
    expect(view.scrollBy).not.toHaveBeenCalled();
    expect(js()).toBe("1");
  });

  it.each([
    ["the reader has scrolled", { js: `1${HELD}`, scrollY: 1300 }],
    ["the reader has scrolled a large list", { js: `1${HELD}`, scrollY: 1137, later: true, wheeled: true }],
    ["the reader has pressed something", { js: `1${HELD}`, scrollY: 1200, pressed: true }],
    ["the reader has touched the page", { js: `1${HELD}`, scrollY: 1200, touched: true }],
    ["the focus is in the page", { js: `1${HELD}`, scrollY: 1200, focused: "a" }],
    ["the card is gone", { js: "1#place;bag-z;40.00;1200.00;", scrollY: 1200 }],
    ["the place is not one this script wrote", { js: "1#place;bag-b;NaN;1200.00;", scrollY: 1200 }],
    ["the place is cut short", { js: "1#place;bag-b", scrollY: 1200 }],
  ])("leaves the page where it is when %s, and still lets cards be skipped again", (_, options) => {
    const { view, js, runFrames } = listing(options);
    runFrames();
    expect(view.scrollBy).not.toHaveBeenCalled();
    expect(js()).toBe("1");
  });

  it("keeps the fragment of a section link", () => {
    const { js, runFrames } = listing({ js: `1#table${HELD}`, state: HELD, scrollY: 1200 });
    runFrames();
    expect(js()).toBe("1#table");
  });
});

describe("the boot snippet", () => {
  afterEach(() => {
    window.history.replaceState(null, "");
    document.onreadystatechange = null;
    window.onload = null;
    delete document.documentElement.dataset.js;
    delete document.documentElement.dataset.t;
    delete document.documentElement.dataset.w;
    window.ontouchstart = null;
    window.onwheel = null;
  });

  it("puts the place in data-js, whose # has the page laid out in full", () => {
    window.history.replaceState(HELD, "");
    new Function(bootScript())();
    expect(document.documentElement.dataset.js).toBe(`1${HELD}`);
  });

  it("marks a touch", () => {
    new Function(bootScript("/assets/controls-AbCd_9-z.js").replace("import(", "Promise.resolve("))();
    expect(document.documentElement.dataset.t).toBeUndefined();
    window.ontouchstart?.(new Event("touchstart") as TouchEvent);
    expect(document.documentElement.dataset.t).toBe("1");
  });

  it("marks a wheel on the listing", () => {
    new Function(bootScript("/assets/listing-controls-AbCd_9-z.js").replace("import(", "Promise.resolve("))();
    expect(document.documentElement.dataset.w).toBeUndefined();
    window.onwheel?.(new Event("wheel") as WheelEvent);
    expect(document.documentElement.dataset.w).toBe("1");
  });
});
