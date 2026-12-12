import { brotliCompressSync, constants } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BOOT_SCRIPT, BOOT_SCRIPT_MAX_BYTES, bootScript, footerBootScript } from "../src/scripts/boot.ts";
import { applyUnits } from "../src/scripts/controls-dom.ts";
import { browserTimeZone, readUnits, THEME_KEY, UNITS_KEY } from "../src/scripts/prefs.ts";
import type { MeasureUnit } from "../src/scripts/units.ts";
import { formatImperial } from "../src/scripts/units.ts";

/** Pins the zone `Intl` reports; returns the spy so a test can count the formatters built. */
function intlZone(timeZone: string) {
  return vi
    .spyOn(Intl, "DateTimeFormat")
    .mockImplementation(() => ({ resolvedOptions: () => ({ timeZone }) }) as unknown as Intl.DateTimeFormat);
}

/**
 * Pins the time zone the snippet reads through both of its sources, Temporal and `Intl`, so the default (units rule 7)
 * depends on neither the machine's zone nor whether the test runtime ships Temporal.
 */
function inTimeZone(timeZone: string) {
  intlZone(timeZone);
  vi.stubGlobal("Temporal", { Now: { timeZoneId: () => timeZone } });
}

beforeEach(() => inTimeZone("Europe/London"));
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("BOOT_SCRIPT", () => {
  it("stays under 1 KB raw and brotli (ADR-0015 / ADR-0017) and contains no </script or eval", () => {
    const raw = Buffer.byteLength(BOOT_SCRIPT, "utf8");
    const brotli = brotliCompressSync(BOOT_SCRIPT, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } }).length;
    expect(raw).toBeLessThan(BOOT_SCRIPT_MAX_BYTES);
    expect(brotli).toBeLessThan(BOOT_SCRIPT_MAX_BYTES);
    expect(BOOT_SCRIPT).not.toMatch(/<\/script/i);
    expect(BOOT_SCRIPT).not.toMatch(/\beval\b|\bFunction\b/);
  });

  it("has no volume conversion: no cubic inches, no litre factor (units rule 5)", () => {
    expect(BOOT_SCRIPT).not.toMatch(/cu in|61\.0237/);
    expect(BOOT_SCRIPT).not.toContain('"l"');
  });

  it("applies saved theme and imperial units, matching formatImperial across edge cases, and skips what applyUnits skips", () => {
    const cases: Array<{ unit: MeasureUnit; v: string; metric: string }> = [
      { unit: "g", v: "0", metric: "0 g" },
      { unit: "g", v: "340", metric: "340 g" },
      { unit: "g", v: "453", metric: "453 g" },
      { unit: "g", v: "454", metric: "454 g" },
      { unit: "g", v: "520", metric: "520 g" },
      { unit: "g", v: "1234", metric: "1.23 kg" },
      { unit: "mm", v: "254", metric: "254 mm" },
      { unit: "mm", v: "480", metric: "480 mm" },
      { unit: "gpl", v: "36.4", metric: "36.4 g/L" },
      { unit: "gpl", v: "17.3", metric: "17.3 g/L" },
    ];

    const root = document.documentElement;
    delete root.dataset.theme;
    delete root.dataset.units;
    document.body.innerHTML = [
      ...cases.map(
        (c, i) =>
          `<span id="m-${i}" data-unit="${c.unit}" data-v="${c.v}" data-i="${formatImperial(c.unit, Number(c.v))}">${c.metric}</span>`,
      ),
      // Neither the snippet nor applyUnits reads data-v (the build writes data-i; the end-to-end test checks every
      // built data-v), so these swap to their data-i.
      '<span id="bad-empty" data-unit="g" data-v="" data-i="1.15 lb">520 g</span>',
      '<span id="bad-text" data-unit="g" data-v="abc" data-i="1.15 lb">520 g</span>',
      // An unknown unit or an empty imperial text is left as it is, as applyUnits leaves it.
      '<span id="bad-unit" data-unit="km" data-v="10" data-i="6.2 mi">10 km</span>',
      '<span id="empty-i" data-unit="g" data-v="520" data-i="">520 g</span>',
      // A stale volume label from before units rule 5 was restored: left in litres.
      '<span id="old-litres" data-unit="l" data-v="30">30 L</span>',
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
    expect(document.getElementById("bad-empty")?.textContent).toBe("1.15 lb");
    expect(document.getElementById("bad-text")?.textContent).toBe("1.15 lb");
    for (const [id, metric] of [
      ["bad-unit", "10 km"],
      ["empty-i", "520 g"],
      ["old-litres", "30 L"],
    ] as const) {
      expect(document.getElementById(id)?.textContent, id).toBe(metric);
      expect(document.getElementById(id)?.dataset.m, id).toBeUndefined();
    }

    // The controls take over from the snippet: switching to metric restores every span the snippet swapped, and
    // switching back gives what the snippet gave.
    const swapped = () => [...document.body.querySelectorAll("span")].map((el) => [el.id, el.textContent]);
    const afterBoot = swapped();
    applyUnits(document, "metric");
    for (const [i, c] of cases.entries()) expect(document.getElementById(`m-${i}`)?.textContent).toBe(c.metric);
    expect(document.getElementById("bad-empty")?.textContent).toBe("520 g");
    expect(document.getElementById("bad-text")?.textContent).toBe("520 g");
    applyUnits(document, "imperial");
    expect(swapped()).toEqual(afterBoot);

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

describe("BOOT_SCRIPT and the default units (units rule 7)", () => {
  afterEach(() => {
    delete document.documentElement.dataset.units;
    localStorage.clear();
  });

  const run = (timeZone: string, saved: string | null) => {
    document.body.innerHTML = '<span id="w" data-unit="g" data-v="520" data-i="1.15 lb">520 g</span> end';
    localStorage.clear();
    delete document.documentElement.dataset.units;
    if (saved !== null) localStorage.setItem(UNITS_KEY, saved);
    inTimeZone(timeZone);
    new Function(BOOT_SCRIPT)();
    return { units: document.documentElement.dataset.units, text: document.getElementById("w")?.textContent };
  };

  it("shows imperial when nothing is saved and the browser's time zone is in the United States", () => {
    for (const zone of ["America/New_York", "America/Los_Angeles", "Pacific/Honolulu", "America/Indiana/Knox"]) {
      expect(run(zone, null), zone).toEqual({ units: "imperial", text: "1.15 lb" });
    }
  });

  it("stays metric when nothing is saved and the time zone is elsewhere", () => {
    for (const zone of ["Europe/London", "America/Toronto", "America/Mexico_City", "Asia/Kolkata"]) {
      expect(run(zone, null), zone).toEqual({ units: undefined, text: "520 g" });
    }
  });

  it("lets the reader's saved choice win over the time zone", () => {
    expect(run("America/Chicago", "metric")).toEqual({ units: undefined, text: "520 g" });
    expect(run("Europe/London", "imperial")).toEqual({ units: "imperial", text: "1.15 lb" });
  });

  it("falls back to the time zone when the saved value is malformed, and to metric when it cannot read one", () => {
    expect(run("America/Denver", "furlongs")).toEqual({ units: "imperial", text: "1.15 lb" });
    vi.spyOn(Intl, "DateTimeFormat").mockImplementation(() => {
      throw new Error("no Intl");
    });
    vi.stubGlobal("Temporal", undefined);
    localStorage.clear();
    delete document.documentElement.dataset.units;
    document.body.innerHTML = '<span id="w" data-unit="g" data-v="520" data-i="1.15 lb">520 g</span> end';
    new Function(BOOT_SCRIPT)();
    expect(document.documentElement.dataset.units).toBeUndefined();
    expect(document.getElementById("w")?.textContent).toBe("520 g");
  });
});

// 78 (a1): the snippet reads the zone through Temporal first, as `browserTimeZone()` does, because the first
// `Intl.DateTimeFormat()` in a fresh page loads the locale's formatting data inside the parser's first task, before the
// first paint (8–18 ms of Lighthouse-measured main-thread time on an M4, 4 Dec 2026). Whatever Temporal does, the
// first paint and the controls must pick the same units, or the controls switch the page after it has painted.
describe("BOOT_SCRIPT's time zone: Temporal first, Intl as the fallback, in step with the controls", () => {
  const SRC = "/assets/controls-AbCd_9-z.js";
  const US = "America/Chicago";
  const ELSEWHERE = "Europe/London";
  type Mode = "working" | "absent" | "partial" | "throwing";
  const MODES: Mode[] = ["working", "absent", "partial", "throwing"];
  let temporalCalls = 0;

  /**
   * Sets up Temporal in `mode`, reporting `zone` when it works. `Intl` reports `zone` too, except under a working
   * Temporal, where it reports the other zone: a snippet that read `Intl` there would pick the wrong units.
   */
  const zoneSources = (mode: Mode, zone: string) => {
    temporalCalls = 0;
    const intl = intlZone(mode === "working" ? (zone === US ? ELSEWHERE : US) : zone);
    intl.mockClear();
    // `vi.unstubAllGlobals()` puts back whatever the runtime had, deleted here or not.
    if (mode === "absent") Reflect.deleteProperty(globalThis, "Temporal");
    else
      vi.stubGlobal(
        "Temporal",
        mode === "partial"
          ? {}
          : {
              Now: {
                timeZoneId: () => {
                  temporalCalls++;
                  if (mode === "throwing") throw new RangeError("no host time zone");
                  return zone;
                },
              },
            },
      );
    return intl;
  };

  const firstPaint = (snippet: string, saved: string | null) => {
    document.body.innerHTML = '<span id="w" data-unit="g" data-v="520" data-i="1.15 lb">520 g</span> end';
    delete document.documentElement.dataset.units;
    localStorage.clear();
    if (saved !== null) localStorage.setItem(UNITS_KEY, saved);
    new Function("I", snippet.replace("import(", "I("))(() => Promise.resolve());
    document.onreadystatechange = null;
    window.onload = null;
    // Annotated: TypeScript keeps the `delete` above as narrowing, though the snippet sets the attribute.
    const units: string = document.documentElement.dataset.units ?? "metric";
    expect(document.getElementById("w")?.textContent).toBe(units === "imperial" ? "1.15 lb" : "520 g");
    return units;
  };

  beforeEach(() => {
    vi.stubGlobal("setTimeout", () => 0);
    vi.stubGlobal("requestAnimationFrame", () => 0);
  });
  afterEach(() => {
    delete document.documentElement.dataset.units;
    localStorage.clear();
  });

  it("picks the units the controls pick, for every Temporal, zone and saved choice", () => {
    for (const snippet of [BOOT_SCRIPT, bootScript(SRC)]) {
      for (const mode of MODES) {
        for (const zone of [US, ELSEWHERE]) {
          for (const choice of [null, "metric", "imperial", "furlongs"]) {
            const label = `${mode} ${zone} saved=${choice} ${snippet === BOOT_SCRIPT ? "" : "with path"}`;
            zoneSources(mode, zone);
            const atFirstPaint = firstPaint(snippet, choice);
            const controls = readUnits(localStorage, browserTimeZone());
            const expected =
              choice === "metric" || choice === "imperial" ? choice : zone === US ? "imperial" : "metric";
            expect(atFirstPaint, label).toBe(expected);
            expect(controls, label).toBe(expected);
          }
        }
      }
    }
  });

  it("builds no date formatter when Temporal reports the zone", () => {
    for (const snippet of [BOOT_SCRIPT, bootScript(SRC)]) {
      const intl = zoneSources("working", US);
      expect(firstPaint(snippet, null)).toBe("imperial");
      expect(temporalCalls).toBe(1);
      expect(intl).not.toHaveBeenCalled();
    }
  });

  it("reads no zone at all when the reader has saved a choice", () => {
    for (const choice of ["metric", "imperial"]) {
      const intl = zoneSources("working", US);
      firstPaint(BOOT_SCRIPT, choice);
      expect(temporalCalls, choice).toBe(0);
      expect(intl, choice).not.toHaveBeenCalled();
    }
  });

  it("stays metric, as the controls do, when neither Temporal nor Intl can give a zone", () => {
    for (const mode of ["absent", "partial", "throwing"] as const) {
      zoneSources(mode, US);
      vi.spyOn(Intl, "DateTimeFormat").mockImplementation(() => {
        throw new Error("no Intl");
      });
      expect(firstPaint(BOOT_SCRIPT, null), mode).toBe("metric");
      expect(readUnits(localStorage, browserTimeZone()), mode).toBe("metric");
    }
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
    document.onreadystatechange = null;
    window.onload = null;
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
      '<span id="a" data-unit="g" data-v="340" data-i="12.0\u202foz">340 g</span>' +
      '<span id="b" data-unit="g" data-v="520" data-i="1.15\u202flb">52</span>';
    localStorage.setItem(UNITS_KEY, "imperial");
    new Function(BOOT_SCRIPT)();
    const [a, b] = [document.getElementById("a"), document.getElementById("b")];
    expect(a?.textContent).toBe(formatImperial("g", 340));
    expect(b?.textContent).toBe("52");
    expect(b?.dataset.m).toBeUndefined();

    // The next chunk finishes the label and starts another.
    if (b) b.textContent = "520 g";
    document.body.insertAdjacentHTML(
      "beforeend",
      '<span id="c" data-unit="mm" data-v="480" data-i="18.9\u202fin">4</span>',
    );
    nextFrame();
    const c = document.getElementById("c");
    expect(b?.textContent).toBe(formatImperial("g", 520));
    expect(b?.dataset.m).toBe("520 g");
    expect(c?.textContent).toBe("4");

    // Once anything follows the last label it is whole, and converts on that frame, before the next paint: waiting
    // for DOMContentLoaded (which a deferred module holds back) would paint it metric first, a layout shift.
    if (c) c.textContent = "480 mm";
    document.body.append(" rest of the page");
    nextFrame();
    expect(c?.textContent).toBe(formatImperial("mm", 480));
    expect(c?.dataset.m).toBe("480 mm");

    // Parsing ends: the last pass runs on the ready state change and writes nothing more. The controls then switch
    // the page to metric, and neither the change to "complete" nor a frame still queued swaps it back.
    state = "interactive";
    document.dispatchEvent(new Event("readystatechange"));
    expect(c?.textContent).toBe(formatImperial("mm", 480));
    expect(c?.dataset.m).toBe("480 mm");
    applyUnits(document, "metric");
    state = "complete";
    document.dispatchEvent(new Event("readystatechange"));
    nextFrame();
    expect([a, b, c].map((el) => el?.textContent)).toEqual(["340 g", "520 g", "480 mm"]);
    expect(document.documentElement.dataset.units).toBeUndefined();
  });

  // settle-r1 F1: the controls can load before the document is complete (3 s after it is parsed, when an image or
  // font holds the load event back). A pass on the change to "complete", or on a frame queued while it was still
  // loading, would put back the imperial text the reader has just switched away from.
  it("never swaps again once the document is parsed, so a switch to metric holds through 'complete' (both snippets)", () => {
    vi.stubGlobal("setTimeout", () => 0);
    for (const [name, snippet] of [
      ["without a controls path", BOOT_SCRIPT],
      ["with a controls path", bootScript("/assets/controls-AbCd_9-z.js")],
    ] as const) {
      frames = [];
      state = "loading";
      delete document.documentElement.dataset.units;
      document.body.innerHTML =
        '<span id="a" data-unit="g" data-v="340" data-i="12.0\u202foz">340 g</span> ' +
        '<span id="b" data-unit="mm" data-v="480" data-i="18.9\u202fin">480 mm</span>';
      localStorage.setItem(UNITS_KEY, "imperial");
      new Function(snippet)();
      const [a, b] = [document.getElementById("a"), document.getElementById("b")];
      expect(a?.textContent, name).toBe("12.0\u202foz");
      expect(b?.textContent, name).toBe("480 mm");
      expect(frames, name).toHaveLength(1);

      state = "interactive";
      document.dispatchEvent(new Event("readystatechange"));
      expect([a?.textContent, b?.textContent], name).toEqual(["12.0\u202foz", "18.9\u202fin"]);

      applyUnits(document, "metric");
      state = "complete";
      document.dispatchEvent(new Event("readystatechange"));
      nextFrame();
      expect([a?.textContent, b?.textContent], name).toEqual(["340 g", "480 mm"]);
      expect(document.documentElement.dataset.units, name).toBeUndefined();
      expect(frames, name).toHaveLength(0);
      document.onreadystatechange = null;
      window.onload = null;
    }
  });

  it("leaves a label alone while its parent is still open, though the label is the last child", () => {
    document.body.innerHTML = '<p id="p"><span id="a" data-unit="g" data-v="340" data-i="12.0\u202foz">34</span></p>';
    localStorage.setItem(UNITS_KEY, "imperial");
    new Function(BOOT_SCRIPT)();
    expect(document.getElementById("a")?.textContent).toBe("34");
    const a = document.getElementById("a");
    if (a) a.textContent = "340 g";
    document.getElementById("p")?.append(" g");
    nextFrame();
    expect(a?.textContent).toBe(formatImperial("g", 340));
  });

  // The last pass runs when the ready state changes as parsing ends (just before DOMContentLoaded), with no frame in
  // between: the page's last label, left alone while it could still be growing, is swapped then.
  it("swaps the last label when the document is parsed, before any further frame", () => {
    document.body.innerHTML = '<span id="a" data-unit="g" data-v="340" data-i="12.0 oz">340 g</span>';
    localStorage.setItem(UNITS_KEY, "imperial");
    new Function(BOOT_SCRIPT)();
    const a = document.getElementById("a");
    expect(a?.textContent).toBe("340 g");
    state = "interactive";
    document.dispatchEvent(new Event("readystatechange"));
    expect(a?.textContent).toBe(formatImperial("g", 340));
    expect(a?.dataset.m).toBe("340 g");
    // Parsing is over, so no frame is asked for again.
    frames = [];
    document.dispatchEvent(new Event("readystatechange"));
    expect(frames).toHaveLength(0);
    document.onreadystatechange = null;
  });

  it("with a controls path, runs that last pass from the controls loader's ready state handler, which still loads it", () => {
    const delays: Array<number | undefined> = [];
    vi.stubGlobal("setTimeout", (_cb: () => void, ms?: number) => delays.push(ms));
    document.body.innerHTML = '<span id="a" data-unit="mm" data-v="480" data-i="18.9 in">480 mm</span>';
    localStorage.setItem(UNITS_KEY, "imperial");
    new Function(bootScript("/assets/controls-AbCd_9-z.js"))();
    const a = document.getElementById("a");
    expect(a?.textContent).toBe("480 mm");
    state = "interactive";
    document.dispatchEvent(new Event("readystatechange"));
    expect(a?.textContent).toBe(formatImperial("mm", 480));
    expect(delays).toEqual([3000]);
    document.onreadystatechange = null;
    window.onload = null;
  });
});

const FOOTER_SRC = "/assets/controls-AbCd_9-z.js";
const FOOTER_BOOT = footerBootScript(FOOTER_SRC);

// The listing lays out its deferred blocks from the first frame on a visit that starts at a section link (`listing.css`).
describe("the fragment in data-js", () => {
  const root = document.documentElement;
  afterEach(() => {
    history.replaceState(null, "", location.pathname);
    delete root.dataset.js;
    window.onload = null;
    document.onreadystatechange = null;
  });

  for (const [name, script] of [
    ["BOOT_SCRIPT", BOOT_SCRIPT],
    ["FOOTER_BOOT", FOOTER_BOOT],
  ] as const) {
    it(`${name} adds the address's fragment to data-js, where the listing's styles find it`, () => {
      for (const [address, value] of [
        ["", "1"],
        ["#", "1"],
        ["#about", "1#about"],
        ["#bag-a-b", "1#bag-a-b"],
      ] as const) {
        history.replaceState(null, "", `${location.pathname}${address}`);
        new Function(script)();
        expect(root.dataset.js, address).toBe(value);
        expect(root.matches('[data-js*="#"]'), address).toBe(value !== "1");
      }
    });
  }
});

// Pages with footer units carry the light boot snippet, without measurement text swaps.
describe("FOOTER_BOOT", () => {
  afterEach(() => {
    window.onload = null;
    document.onreadystatechange = null;
    const root = document.documentElement;
    delete root.dataset.theme;
    delete root.dataset.units;
    delete root.dataset.js;
    localStorage.clear();
  });

  it("stays under 1 KB raw and brotli and contains no </script or eval", () => {
    const raw = Buffer.byteLength(FOOTER_BOOT, "utf8");
    const brotli = brotliCompressSync(FOOTER_BOOT, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } }).length;
    expect(raw).toBeLessThan(BOOT_SCRIPT_MAX_BYTES);
    expect(brotli).toBeLessThan(BOOT_SCRIPT_MAX_BYTES);
    expect(FOOTER_BOOT).not.toMatch(/<\/script/i);
    expect(FOOTER_BOOT).not.toMatch(/\beval\b|\bFunction\b/);
    expect(FOOTER_BOOT).toContain(`import("${FOOTER_SRC}")`);
  });

  it("keeps footer preferences without measurement rewrites", () => {
    expect(FOOTER_BOOT).toContain("cj-units");
    expect(FOOTER_BOOT).not.toContain("data-unit");
    expect(FOOTER_BOOT).not.toContain("data-i");
    expect(Buffer.byteLength(FOOTER_BOOT, "utf8")).toBeLessThan(
      Buffer.byteLength(bootScript(FOOTER_SRC), "utf8") - 400,
    );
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
      expect(outcome(FOOTER_BOOT), String(saved)).toEqual(full);
    }
    expect(root.dataset.js).toBe("1");
  });

  it("applies saved units without rewriting measurement labels", () => {
    document.body.innerHTML = '<span id="w" data-unit="g" data-v="340">340 g</span>';
    localStorage.setItem(THEME_KEY, "dark");
    localStorage.setItem(UNITS_KEY, "imperial");
    new Function(FOOTER_BOOT)();
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.dataset.units).toBe("imperial");
    expect(document.getElementById("w")?.textContent).toBe("340 g");
  });

  it("sets nothing but data-js when storage throws", () => {
    // As a browser does that blocks storage: reading `localStorage` itself throws.
    vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new Error("blocked");
    });
    try {
      expect(() => localStorage).toThrow("blocked");
      expect(() => new Function(FOOTER_BOOT)()).not.toThrow();
      expect(document.documentElement.dataset.theme).toBeUndefined();
      expect(document.documentElement.dataset.units).toBeUndefined();
      expect(document.documentElement.dataset.js).toBe("1");
    } finally {
      vi.restoreAllMocks();
    }
  });
});

// P-10 (D-4 option 1, 30 Nov 2026): the controls module is fetched after the first paint, by the boot snippet, so on
// a text-led page only the page and the font are requested before the largest paint. It is loaded with `import()`,
// which Trusted Types does not guard: a script element's `src` is a sink the site's `trusted-types 'none'` refuses.
describe("bootScript(controlsSrc) and footerBootScript(controlsSrc): the controls module loads after the first paint", () => {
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

  it.each([
    ["metric", "metric"],
    ["imperial", "imperial"],
    ["furlongs", undefined],
    [null, undefined],
  ])("applies only a saved valid footer unit (%s) before requesting the module", (saved, units) => {
    const root = document.documentElement;
    delete root.dataset.units;
    document.body.innerHTML = '<span id="footer-weight" data-unit="g" data-i="1 lb">450 g</span>';
    if (saved !== null) localStorage.setItem(UNITS_KEY, saved);
    run(footerBootScript(SRC));
    expect(root.dataset.units).toBe(units);
    expect(document.getElementById("footer-weight")?.textContent).toBe("450 g");
    expect(modules()).toEqual([]);
    delete root.dataset.units;
  });

  it("stays under 1 KB raw and brotli with a hashed controls path, without </script or eval", () => {
    for (const snippet of [bootScript(SRC), footerBootScript(SRC)]) {
      expect(Buffer.byteLength(snippet, "utf8")).toBeLessThan(BOOT_SCRIPT_MAX_BYTES);
      expect(brotliCompressSync(snippet, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } }).length).toBeLessThan(
        BOOT_SCRIPT_MAX_BYTES,
      );
      expect(snippet).not.toMatch(/<\/script/i);
      expect(snippet).not.toMatch(/\beval\b|\bFunction\b/);
    }
    expect(bootScript()).toBe(BOOT_SCRIPT);
    expect(FOOTER_BOOT).toContain(`import("${FOOTER_SRC}")`);
    expect(footerBootScript(SRC)).not.toContain("data-i");
    expect(Buffer.byteLength(footerBootScript(SRC), "utf8")).toBeLessThan(
      Buffer.byteLength(bootScript(SRC), "utf8") - 400,
    );
  });

  it("supports distinct hashed controls entries per page family, each under 1 KB", () => {
    const bag = "/assets/controls-bag-AbCd_9-z.js";
    const listing = "/assets/listing-controls-AbCd_9-z.js";
    for (const path of [SRC, bag, listing]) {
      const snippet = bootScript(path);
      expect(Buffer.byteLength(snippet, "utf8")).toBeLessThan(BOOT_SCRIPT_MAX_BYTES);
      expect(snippet).toContain(`import("${path}")`);
    }
    expect(() => bootScript("https://example.com/a.js")).toThrow(/controls path.*hashed/);
  });

  it("releases listing drawings with the deferred import, never during parsing or the load event", () => {
    const listing = "/assets/listing-controls-AbCd_9-z.js";
    delete document.documentElement.dataset.drawings;
    run(bootScript(listing));
    expect(document.documentElement.dataset.drawings).toBeUndefined();
    window.dispatchEvent(new Event("load"));
    expect(document.documentElement.dataset.drawings).toBeUndefined();
    for (const frame of frames.splice(0)) frame(0);
    expect(document.documentElement.dataset.drawings).toBeUndefined();
    for (const timer of timers.splice(0)) timer();
    expect(document.documentElement.dataset.drawings).toBe("1");
    expect(imported).toEqual([listing]);
    delete document.documentElement.dataset.drawings;
  });

  it("requests nothing until the load event, then adds the module once the next frame has painted", () => {
    for (const snippet of [bootScript(SRC), footerBootScript(SRC)]) {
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

  it.each([bootScript, footerBootScript])("loads the module once after a stalled load (%o)", (snippet) => {
    run(snippet(SRC));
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

  it.each([bootScript, footerBootScript])("loads the module at once on a hidden page (%o)", (snippet) => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    run(snippet(SRC));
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
    const blocked = vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new Error("blocked");
    });
    imported = [];
    try {
      expect(() => localStorage).toThrow("blocked");
      run(bootScript(SRC));
      expect(document.documentElement.dataset.theme).toBeUndefined();
    } finally {
      blocked.mockRestore();
    }
    window.dispatchEvent(new Event("load"));
    for (const cb of frames.splice(0)) cb(0);
    for (const cb of timers.splice(0)) cb();
    // The snippet sets the window's one load handler, so running it twice still adds the module once.
    expect(modules()).toEqual([["import", SRC]]);
  });

  it("uses no Trusted Types sink: no script element, no src, no HTML or code from a string", () => {
    for (const snippet of [bootScript(SRC), footerBootScript(SRC), BOOT_SCRIPT]) {
      expect(snippet).not.toMatch(
        /createElement|\.src\b|setAttribute|innerHTML|outerHTML|insertAdjacentHTML|\.write\(/,
      );
    }
  });

  it("refuses a path that is not a hashed same-origin /assets/*.js file", () => {
    for (const bad of ["https://example.com/a.js", "/assets/controls.js", '/assets/a-12345678.js";alert(1);"']) {
      expect(() => bootScript(bad), bad).toThrow(/hashed/);
      expect(() => footerBootScript(bad), bad).toThrow(/hashed/);
    }
  });
});

it("polls only version fragments while parsing and stops when parsed or found", () => {
  let state = "loading";
  const frames: FrameRequestCallback[] = [];
  Object.defineProperty(document, "readyState", { configurable: true, get: () => state });
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frames.push(cb));
  localStorage.setItem(UNITS_KEY, "metric");
  const run = () =>
    new Function(bootScript("/assets/controls-bag-AbCd_9-z.js").replace("import(", "Promise.resolve("))();
  try {
    for (const hash of ["", "#about"]) {
      location.hash = hash;
      run();
      expect(frames).toHaveLength(0);
    }
    location.hash = "#v-example";
    run();
    expect(frames).toHaveLength(1);
    state = "complete";
    for (const cb of frames.splice(0)) cb(0);
    expect(frames).toHaveLength(0);
    state = "loading";
    run();
    document.body.innerHTML = '<input id="#v-example" type="radio">';
    for (const cb of frames.splice(0)) cb(0);
    expect(Boolean(document.querySelector<HTMLInputElement>("input")?.checked)).toBe(true);
    expect(frames).toHaveLength(0);
  } finally {
    location.hash = "";
    document.body.replaceChildren();
    document.onreadystatechange = null;
    window.onload = null;
    Reflect.deleteProperty(document, "readyState");
    localStorage.clear();
  }
});
