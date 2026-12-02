import { brotliCompressSync, constants } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BOOT_SCRIPT,
  BOOT_SCRIPT_MAX_BYTES,
  bootScript,
  THEME_BOOT_SCRIPT,
  themeBootScript,
} from "../src/scripts/boot.ts";
import { THEME_KEY, UNITS_KEY } from "../src/scripts/prefs.ts";
import type { MeasureUnit } from "../src/scripts/units.ts";
import { formatImperial } from "../src/scripts/units.ts";

describe("BOOT_SCRIPT", () => {
  it("stays under 1 KB raw and brotli (ADR-0015 / ADR-0017) and contains no </script or eval", () => {
    const raw = Buffer.byteLength(BOOT_SCRIPT, "utf8");
    const brotli = brotliCompressSync(BOOT_SCRIPT, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } }).length;
    expect(raw).toBeLessThan(BOOT_SCRIPT_MAX_BYTES);
    expect(brotli).toBeLessThan(BOOT_SCRIPT_MAX_BYTES);
    expect(BOOT_SCRIPT).not.toMatch(/<\/script/i);
    expect(BOOT_SCRIPT).not.toMatch(/\beval\b|\bFunction\b/);
  });

  it("applies saved theme and imperial units, matching formatImperial across edge cases, and ignores malformed values", () => {
    const cases: Array<{ unit: MeasureUnit; v: string; metric: string }> = [
      { unit: "g", v: "0", metric: "0 g" },
      { unit: "g", v: "340", metric: "340 g" },
      { unit: "g", v: "453", metric: "453 g" },
      { unit: "g", v: "454", metric: "454 g" },
      { unit: "g", v: "520", metric: "520 g" },
      { unit: "g", v: "1234", metric: "1.23 kg" },
      { unit: "l", v: "20.5", metric: "20.5 L" },
      { unit: "l", v: "30", metric: "30 L" },
      { unit: "mm", v: "254", metric: "254 mm" },
      { unit: "mm", v: "480", metric: "480 mm" },
      { unit: "gpl", v: "36.4", metric: "36.4 g/L" },
      { unit: "gpl", v: "17.3", metric: "17.3 g/L" },
    ];

    const root = document.documentElement;
    delete root.dataset.theme;
    delete root.dataset.units;
    document.body.innerHTML = [
      ...cases.map((c, i) => `<span id="m-${i}" data-unit="${c.unit}" data-v="${c.v}">${c.metric}</span>`),
      '<span id="bad-empty" data-unit="g" data-v="">keep</span>',
      '<span id="bad-text" data-unit="g" data-v="abc">keep</span>',
      '<span id="bad-unit" data-unit="km" data-v="10">10 km</span>',
    ].join("");

    localStorage.clear();
    localStorage.setItem(THEME_KEY, "dark");
    localStorage.setItem(UNITS_KEY, "imperial");

    // Execute the exact inline snippet in happy-dom (document.readyState is "complete").
    new Function(BOOT_SCRIPT)();

    expect(root.dataset.theme).toBe("dark");
    expect(root.dataset.units).toBe("imperial");
    for (const [i, c] of cases.entries()) {
      const el = document.getElementById(`m-${i}`);
      expect(el?.textContent, `${c.unit}:${c.v}`).toBe(formatImperial(c.unit, Number(c.v)));
      expect(el?.dataset.m).toBe(c.metric);
    }
    expect(document.getElementById("bad-empty")?.textContent).toBe("keep");
    expect(document.getElementById("bad-text")?.textContent).toBe("keep");
    expect(document.getElementById("bad-unit")?.textContent).toBe("10 km");

    // Malformed values leave the static defaults untouched.
    delete root.dataset.theme;
    delete root.dataset.units;
    localStorage.setItem(THEME_KEY, "neon");
    localStorage.setItem(UNITS_KEY, "furlongs");
    new Function(BOOT_SCRIPT)();
    expect(root.dataset.theme).toBeUndefined();
    expect(root.dataset.units).toBeUndefined();
    localStorage.clear();
  });
});

// 35 r18, P3: while the page streams in, the last label found may hold only part of its text (`52` of `520 g`, the
// rest still in the next network chunk). Converting it then would store the part as the metric text to restore.
describe("BOOT_SCRIPT while the document is still loading", () => {
  let frames: FrameRequestCallback[] = [];
  let state: DocumentReadyState = "loading";

  beforeEach(() => {
    frames = [];
    state = "loading";
    Object.defineProperty(document, "readyState", { configurable: true, get: () => state });
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frames.push(cb));
  });
  afterEach(() => {
    Reflect.deleteProperty(document, "readyState");
    vi.unstubAllGlobals();
    delete document.documentElement.dataset.units;
    localStorage.clear();
  });

  const nextFrame = () => {
    const run = frames;
    frames = [];
    for (const cb of run) cb(0);
  };

  it("leaves the last label alone until something follows it", () => {
    document.body.innerHTML =
      '<span id="a" data-unit="g" data-v="340">340 g</span><span id="b" data-unit="g" data-v="520">52</span>';
    localStorage.setItem(UNITS_KEY, "imperial");
    new Function(BOOT_SCRIPT)();
    const [a, b] = [document.getElementById("a"), document.getElementById("b")];
    expect(a?.textContent).toBe(formatImperial("g", 340));
    expect(b?.textContent).toBe("52");
    expect(b?.dataset.m).toBeUndefined();

    // The next chunk finishes the label and starts another.
    if (b) b.textContent = "520 g";
    document.body.insertAdjacentHTML("beforeend", '<span id="c" data-unit="l" data-v="30">3</span>');
    nextFrame();
    const c = document.getElementById("c");
    expect(b?.textContent).toBe(formatImperial("g", 520));
    expect(b?.dataset.m).toBe("520 g");
    expect(c?.textContent).toBe("3");

    // Once anything follows the last label it is whole, and converts on that frame, before the next paint: waiting
    // for DOMContentLoaded (which a deferred module holds back) would paint it metric first, a layout shift.
    if (c) c.textContent = "30 L";
    document.body.append(" rest of the page");
    nextFrame();
    expect(c?.textContent).toBe(formatImperial("l", 30));
    expect(c?.dataset.m).toBe("30 L");

    state = "interactive";
    document.dispatchEvent(new Event("DOMContentLoaded"));
    expect(c?.textContent).toBe(formatImperial("l", 30));
    expect(c?.dataset.m).toBe("30 L");
  });

  it("leaves a label alone while its parent is still open, though the label is the last child", () => {
    document.body.innerHTML = '<p id="p"><span id="a" data-unit="g" data-v="340">34</span></p>';
    localStorage.setItem(UNITS_KEY, "imperial");
    new Function(BOOT_SCRIPT)();
    expect(document.getElementById("a")?.textContent).toBe("34");
    const a = document.getElementById("a");
    if (a) a.textContent = "340 g";
    document.getElementById("p")?.append(" g");
    nextFrame();
    expect(a?.textContent).toBe(formatImperial("g", 340));
  });
});

// ADR-0015 amendment (2026-11-30): pages with no unit label carry the theme part of the boot snippet alone.
describe("THEME_BOOT_SCRIPT", () => {
  afterEach(() => {
    const root = document.documentElement;
    delete root.dataset.theme;
    delete root.dataset.units;
    delete root.dataset.js;
    localStorage.clear();
  });

  it("stays under 1 KB raw and brotli and contains no </script or eval", () => {
    const raw = Buffer.byteLength(THEME_BOOT_SCRIPT, "utf8");
    const brotli = brotliCompressSync(THEME_BOOT_SCRIPT, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } }).length;
    expect(raw).toBeLessThan(BOOT_SCRIPT_MAX_BYTES);
    expect(brotli).toBeLessThan(BOOT_SCRIPT_MAX_BYTES);
    expect(THEME_BOOT_SCRIPT).not.toMatch(/<\/script/i);
    expect(THEME_BOOT_SCRIPT).not.toMatch(/\beval\b|\bFunction\b/);
    expect(themeBootScript()).toBe(THEME_BOOT_SCRIPT);
  });

  it("is the full snippet without its units part", () => {
    expect(THEME_BOOT_SCRIPT).not.toContain("cj-units");
    expect(THEME_BOOT_SCRIPT).not.toContain("data-unit");
    expect(Buffer.byteLength(THEME_BOOT_SCRIPT, "utf8")).toBeLessThan(Buffer.byteLength(BOOT_SCRIPT, "utf8") - 400);
  });

  it("sets the theme exactly as the full snippet does for every saved value", () => {
    const root = document.documentElement;
    for (const saved of ["light", "dark", "auto", "neon", "", null]) {
      const outcome = (script: string) => {
        delete root.dataset.theme;
        delete root.dataset.js;
        localStorage.clear();
        if (saved !== null) localStorage.setItem(THEME_KEY, saved);
        new Function(script)();
        return { theme: root.dataset.theme, js: root.dataset.js };
      };
      const full = outcome(BOOT_SCRIPT);
      expect(outcome(THEME_BOOT_SCRIPT), String(saved)).toEqual(full);
    }
    expect(root.dataset.js).toBe("1");
  });

  it("leaves units and unit labels alone", () => {
    document.body.innerHTML = '<span id="w" data-unit="g" data-v="340">340 g</span>';
    localStorage.setItem(THEME_KEY, "dark");
    localStorage.setItem(UNITS_KEY, "imperial");
    new Function(THEME_BOOT_SCRIPT)();
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.dataset.units).toBeUndefined();
    expect(document.getElementById("w")?.textContent).toBe("340 g");
  });

  it("sets nothing but data-js when storage throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    try {
      expect(() => new Function(THEME_BOOT_SCRIPT)()).not.toThrow();
      expect(document.documentElement.dataset.theme).toBeUndefined();
      expect(document.documentElement.dataset.js).toBe("1");
    } finally {
      vi.restoreAllMocks();
    }
  });
});

// P-10 (D-4 option 1, 30 Nov 2026): the controls module is fetched after the first paint, by the boot snippet, so on
// a text-led page only the page and the font are requested before the largest paint. It is loaded with `import()`,
// which Trusted Types does not guard: a script element's `src` is a sink the site's `trusted-types 'none'` refuses.
describe("bootScript(controlsSrc) and themeBootScript(controlsSrc): the controls module loads after the first paint", () => {
  const SRC = "/assets/controls-AbCd_9-z.js";
  let frames: FrameRequestCallback[] = [];
  let timers: Array<() => void> = [];
  let delays: Array<number | undefined> = [];
  /** Each path the snippet passed to `import()`, in order (see `run`). */
  let imported: string[] = [];

  /**
   * Runs a snippet with its one `import(` call routed to a recorder, since `import()` is syntax a test cannot stub;
   * the real call is exercised in Chromium by `e2e/site.spec.ts` and `e2e/content.spec.ts`.
   */
  const run = (snippet: string): void => {
    expect(snippet.split("import(")).toHaveLength(2);
    new Function("I", snippet.replace("import(", "I("))((path: string) => {
      imported.push(path);
      return Promise.resolve();
    });
  };

  beforeEach(() => {
    frames = [];
    timers = [];
    delays = [];
    imported = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frames.push(cb));
    vi.stubGlobal("setTimeout", (cb: () => void, ms?: number) => {
      delays.push(ms);
      return timers.push(cb);
    });
    for (const s of document.head.querySelectorAll("script")) s.remove();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    window.onload = null;
    document.onreadystatechange = null;
    Reflect.deleteProperty(document, "hidden");
    for (const s of document.head.querySelectorAll("script")) s.remove();
    localStorage.clear();
  });

  /** The modules requested so far: each `import()` call, and any script element (there must be none). */
  const modules = () => [
    ...imported.map((path) => ["import", path]),
    ...[...document.querySelectorAll("script")].map((s) => [s.getAttribute("type"), s.getAttribute("src")]),
  ];

  it("stays under 1 KB raw and brotli with a hashed controls path, without </script or eval", () => {
    for (const snippet of [bootScript(SRC), themeBootScript(SRC)]) {
      expect(Buffer.byteLength(snippet, "utf8")).toBeLessThan(BOOT_SCRIPT_MAX_BYTES);
      expect(brotliCompressSync(snippet, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } }).length).toBeLessThan(
        BOOT_SCRIPT_MAX_BYTES,
      );
      expect(snippet).not.toMatch(/<\/script/i);
      expect(snippet).not.toMatch(/\beval\b|\bFunction\b/);
    }
    expect(bootScript()).toBe(BOOT_SCRIPT);
    expect(themeBootScript()).toBe(THEME_BOOT_SCRIPT);
    expect(themeBootScript(SRC)).not.toContain("cj-units");
    expect(Buffer.byteLength(themeBootScript(SRC), "utf8")).toBeLessThan(
      Buffer.byteLength(bootScript(SRC), "utf8") - 400,
    );
  });

  it("requests nothing until the load event, then adds the module once the next frame has painted", () => {
    for (const snippet of [bootScript(SRC), themeBootScript(SRC)]) {
      frames = [];
      timers = [];
      imported = [];
      run(snippet);
      expect(modules()).toEqual([]);
      expect(frames).toHaveLength(0);
      window.dispatchEvent(new Event("load"));
      expect(modules()).toEqual([]);
      for (const cb of frames.splice(0)) cb(0);
      // The frame callback runs before that frame paints; the task it queues runs after it.
      expect(modules()).toEqual([]);
      for (const cb of timers.splice(0)) cb();
      expect(modules()).toEqual([["import", SRC]]);
    }
  });

  const runTimers = () => {
    for (const cb of timers.splice(0)) cb();
  };
  const runFrames = () => {
    for (const cb of frames.splice(0)) cb(0);
  };

  it("loads the module a few seconds after the page is parsed when the load event is held back, once", () => {
    run(bootScript(SRC));
    document.onreadystatechange?.(new Event("readystatechange"));
    // The cap is only a timer: nothing is requested until it fires.
    expect(delays).toEqual([3000]);
    expect(modules()).toEqual([]);
    runTimers();
    // Then the same wait as after the load event: the next frame, and a task once it has painted.
    expect(modules()).toEqual([]);
    runFrames();
    expect(modules()).toEqual([]);
    runTimers();
    expect(modules()).toEqual([["import", SRC]]);
    // The stalled resource arrives at last: the load event adds nothing.
    window.dispatchEvent(new Event("load"));
    runFrames();
    runTimers();
    expect(modules()).toEqual([["import", SRC]]);
  });

  it("loads the module at once when the page is hidden at load, where no animation frame runs", () => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    run(bootScript(SRC));
    expect(modules()).toEqual([]);
    window.dispatchEvent(new Event("load"));
    expect(modules()).toEqual([["import", SRC]]);
    expect(frames).toHaveLength(0);
  });

  it("still loads the module when storage throws, and still applies a saved theme", () => {
    localStorage.setItem(THEME_KEY, "dark");
    run(bootScript(SRC));
    expect(document.documentElement.dataset.theme).toBe("dark");
    delete document.documentElement.dataset.theme;
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
    });
    imported = [];
    run(bootScript(SRC));
    window.dispatchEvent(new Event("load"));
    for (const cb of frames.splice(0)) cb(0);
    for (const cb of timers.splice(0)) cb();
    // The snippet sets the window's one load handler, so running it twice still adds the module once.
    expect(modules()).toEqual([["import", SRC]]);
  });

  it("uses no Trusted Types sink: no script element, no src, no HTML or code from a string", () => {
    for (const snippet of [bootScript(SRC), themeBootScript(SRC), BOOT_SCRIPT, THEME_BOOT_SCRIPT]) {
      expect(snippet).not.toMatch(
        /createElement|\.src\b|setAttribute|innerHTML|outerHTML|insertAdjacentHTML|\.write\(/,
      );
    }
  });

  it("refuses a path that is not a hashed same-origin /assets/*.js file", () => {
    for (const bad of ["https://example.com/a.js", "/assets/controls.js", '/assets/a-12345678.js";alert(1);"']) {
      expect(() => bootScript(bad), bad).toThrow(/hashed/);
      expect(() => themeBootScript(bad), bad).toThrow(/hashed/);
    }
  });
});
