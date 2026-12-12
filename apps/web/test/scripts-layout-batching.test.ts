import { describe, expect, it, vi } from "vitest";
import {
  applyTheme,
  applyUnits,
  followSheetNav,
  initBagControls,
  initThemeControls,
  syncPrefControls,
  syncScrollBoxes,
} from "../src/scripts/controls-dom.ts";
import type { StorageLike } from "../src/scripts/prefs.ts";

// #52: on a fabric note, `initThemeControls` runs between first paint and interactive, so at Lighthouse's 4x CPU every
// layout it forces is blocking time against a budget of under 50 ms. These check that a default load writes nothing
// it need not, and that every layout read comes before every write.

const emptyStorage = (): StorageLike => ({ getItem: () => null, setItem: () => {}, removeItem: () => {} });

const makeDoc = (html: string): Document => new DOMParser().parseFromString(html, "text/html");

/** Every DOM mutation `run` makes under `doc` (attributes, text and children). */
function mutations(doc: Document, run: () => void): MutationRecord[] {
  const observer = new MutationObserver(() => {});
  observer.observe(doc.documentElement, { subtree: true, attributes: true, childList: true, characterData: true });
  run();
  const records = observer.takeRecords();
  observer.disconnect();
  return records;
}

/** The header's controls as built (`src/Controls.tsx`): Auto and Metric pressed, and the theme select. */
const PREFS = `<div data-controls="prefs" hidden>
  <button type="button" data-units-set="metric" aria-pressed="true">Metric</button>
  <button type="button" data-units-set="imperial" aria-pressed="false">Imperial</button>
  <button type="button" data-theme-cycle>Theme: <span data-theme-label>Auto</span></button>
  <button type="button" data-theme-set="system" aria-pressed="true">Auto</button>
  <button type="button" data-theme-set="dark" aria-pressed="false">Dark</button>
  <select data-theme-select><option value="system" selected>Auto</option><option value="dark">Dark</option></select>
  <select data-units-select><option value="metric" selected>Metric</option><option value="imperial">Imperial</option></select>
</div>`;

const LABELS = `<span id="w" data-unit="g" data-v="340" data-i="12.0 oz">340 g</span>
  <span id="h" data-unit="mm" data-v="480" data-i="18.9 in">48 cm</span>
  <p data-bsw-status>Light weighs 340 g.</p>`;

/** Counts writes to a select's `value` (a property, so no mutation record shows it). */
function countValueWrites(select: HTMLSelectElement): () => number {
  let writes = 0;
  const proto = Object.getPrototypeOf(select) as object;
  const desc =
    Object.getOwnPropertyDescriptor(proto, "value") ??
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value");
  Object.defineProperty(select, "value", {
    configurable: true,
    get: () => desc?.get?.call(select),
    set: (v: string) => {
      writes++;
      desc?.set?.call(select, v);
    },
  });
  return () => writes;
}

describe("a default load rewrites nothing the page already shows", () => {
  it("syncPrefControls leaves the built Auto and Metric controls untouched, and writes only what a change moves", () => {
    const doc = makeDoc(`<!DOCTYPE html><html><body>${PREFS}</body></html>`);
    const selects = [...doc.querySelectorAll<HTMLSelectElement>("select")].map(countValueWrites);
    expect(mutations(doc, () => syncPrefControls(doc, "system", "metric"))).toEqual([]);
    expect(selects.map((writes) => writes())).toEqual([0, 0]);

    const changed = mutations(doc, () => syncPrefControls(doc, "dark", "imperial"));
    // The label's text, and two pairs of buttons whose pressed state turned round.
    expect(changed.filter((r) => r.type === "attributes").map((r) => (r.target as Element).textContent)).toEqual([
      "Auto",
      "Dark",
      "Metric",
      "Imperial",
    ]);
    expect(doc.querySelector("[data-theme-label]")?.textContent).toBe("Dark");
    expect(selects.map((writes) => writes())).toEqual([1, 1]);
    expect([...doc.querySelectorAll("select")].map((s) => s.value)).toEqual(["dark", "imperial"]);

    // The same choice again writes nothing.
    expect(mutations(doc, () => syncPrefControls(doc, "dark", "imperial"))).toEqual([]);
    expect(selects.map((writes) => writes())).toEqual([1, 1]);
  });

  it("applyTheme and applyUnits write nothing on a metric, Auto page, and still switch to imperial and back", () => {
    const doc = makeDoc(`<!DOCTYPE html><html><body>${LABELS}</body></html>`);
    const root = doc.documentElement;
    expect(
      mutations(doc, () => {
        applyTheme(root, "system");
        applyUnits(doc, "metric");
      }),
    ).toEqual([]);
    // No `data-m` until a label changes, and the build status is left as it is: the units did not change.
    expect(doc.getElementById("w")?.dataset.m).toBeUndefined();
    expect(doc.querySelector("[data-bsw-status]")?.textContent).toBe("Light weighs 340 g.");

    applyUnits(doc, "imperial");
    expect(root.dataset.units).toBe("imperial");
    expect([doc.getElementById("w")?.textContent, doc.getElementById("h")?.textContent]).toEqual([
      "12.0 oz",
      "18.9 in",
    ]);
    expect(doc.querySelector("[data-bsw-status]")?.textContent).toBe("");
    expect(mutations(doc, () => applyUnits(doc, "imperial"))).toEqual([]);

    applyUnits(doc, "metric");
    expect(root.dataset.units).toBeUndefined();
    expect([doc.getElementById("w")?.textContent, doc.getElementById("h")?.textContent]).toEqual(["340 g", "48 cm"]);
    expect(mutations(doc, () => applyUnits(doc, "metric"))).toEqual([]);

    applyTheme(root, "dark");
    expect(mutations(doc, () => applyTheme(root, "dark"))).toEqual([]);
    applyTheme(root, "system");
    expect(root.dataset.theme).toBeUndefined();
  });

  it("a default load of initBagControls changes only the preference controls' hidden attribute", () => {
    const doc = makeDoc(
      `<!DOCTYPE html><html><body>${PREFS}<main>${LABELS}<section class="table-wrap"><table></table></section></main></body></html>`,
    );
    const records = mutations(doc, () => initBagControls(doc, { storage: emptyStorage(), timeZone: "Europe/London" }));
    expect(records.map((r) => `${(r.target as Element).tagName}[${r.attributeName}]`)).toEqual(["DIV[hidden]"]);
  });
});

/** A scroll box whose layout reads and tab-order writes are logged in `log`, in the order they happen. */
function loggedBox(doc: Document, log: string[], name: string, size: { scroll: number; client: number }): HTMLElement {
  const box = doc.createElement("section");
  box.className = "table-wrap";
  const read = (prop: string, value: number) =>
    Object.defineProperty(box, prop, {
      configurable: true,
      get: () => {
        log.push(`read ${name}`);
        return value;
      },
    });
  read("scrollWidth", size.scroll);
  read("clientWidth", size.client);
  read("scrollHeight", 0);
  read("clientHeight", 0);
  const setAttribute = box.setAttribute.bind(box);
  const removeAttribute = box.removeAttribute.bind(box);
  box.setAttribute = (attr: string, value: string) => {
    log.push(`write ${name}`);
    setAttribute(attr, value);
  };
  box.removeAttribute = (attr: string) => {
    log.push(`write ${name}`);
    removeAttribute(attr);
  };
  Object.defineProperty(box, "tabIndex", {
    configurable: true,
    set: (v: number) => box.setAttribute("tabindex", String(v)),
  });
  doc.body.append(box);
  return box;
}

describe("the scroll boxes", () => {
  it("are all measured before any is written, and one already in the right state is not written", () => {
    const doc = makeDoc("<!DOCTYPE html><html><body></body></html>");
    const log: string[] = [];
    const scrolls = loggedBox(doc, log, "a", { scroll: 900, client: 300 });
    const fits = loggedBox(doc, log, "b", { scroll: 300, client: 300 });
    fits.setAttribute("tabindex", "0");
    const fitsAlready = loggedBox(doc, log, "c", { scroll: 300, client: 300 });
    const scrollsAlready = loggedBox(doc, log, "d", { scroll: 900, client: 300 });
    scrollsAlready.setAttribute("tabindex", "0");
    log.length = 0;

    syncScrollBoxes(doc);
    const firstWrite = log.findIndex((entry) => entry.startsWith("write"));
    expect(log.slice(firstWrite).every((entry) => entry.startsWith("write"))).toBe(true);
    expect(log.filter((entry) => entry.startsWith("write"))).toEqual(["write a", "write b"]);
    expect([scrolls, fits, fitsAlready, scrollsAlready].map((box) => box.getAttribute("tabindex"))).toEqual([
      "0",
      null,
      null,
      "0",
    ]);

    // Nothing changed, so nothing is written.
    log.length = 0;
    syncScrollBoxes(doc);
    expect(log.filter((entry) => entry.startsWith("write"))).toEqual([]);
  });

  it("take a tab stop for content taller than the box, unless the box only has its reserved height", () => {
    const tall = (maxHeight: string, laidOut: boolean) => {
      const box = document.createElement("section");
      box.className = "table-scroll";
      box.style.maxHeight = maxHeight;
      const sizes = { scrollWidth: 300, clientWidth: 300, scrollHeight: 900, clientHeight: 600 };
      for (const [prop, value] of Object.entries(sizes)) Object.defineProperty(box, prop, { value });
      const table = document.createElement("table");
      table.checkVisibility = (options) => laidOut || !options?.contentVisibilityAuto;
      box.append(table);
      document.body.append(box);
      return box;
    };
    const boxes = [tall("600px", false), tall("600px", true), tall("none", true), tall("none", false), tall("", false)];
    const tabStops = () => boxes.map((box) => box.getAttribute("tabindex"));
    const expected = ["0", "0", "0", null, null];
    try {
      syncScrollBoxes(document);
      expect(tabStops()).toEqual(expected);
      // The same from a page as built, where every box is a tab stop.
      for (const box of boxes) box.setAttribute("tabindex", "0");
      syncScrollBoxes(document);
      expect(tabStops()).toEqual(expected);
    } finally {
      for (const box of boxes) box.remove();
    }
  });

  it("keep a tab stop on a box with a height cap while its content is skipped, which reports no overflow", () => {
    // Chromium gives skipped content no layout, so the box's scroll sizes equal its client sizes until it is drawn.
    const skipped = (maxHeight: string) => {
      const box = document.createElement("section");
      box.className = "table-scroll";
      box.style.maxHeight = maxHeight;
      box.setAttribute("tabindex", "0");
      const sizes = { scrollWidth: 300, clientWidth: 300, scrollHeight: 600, clientHeight: 600 };
      for (const [prop, value] of Object.entries(sizes)) Object.defineProperty(box, prop, { value });
      const table = document.createElement("table");
      table.checkVisibility = (options) => !options?.contentVisibilityAuto;
      box.append(table);
      document.body.append(box);
      return box;
    };
    const boxes = [skipped("600px"), skipped("none")];
    try {
      syncScrollBoxes(document);
      expect(boxes.map((box) => box.getAttribute("tabindex"))).toEqual(["0", null]);
    } finally {
      for (const box of boxes) box.remove();
    }
  });

  it("count a drawing strip in a skipped card as scrolling without measuring it, until its card is drawn", () => {
    const measured: string[] = [];
    const drawn = new Set(["a"]);
    const strip = (name: string, scroll: number, tabStop: boolean) => {
      const box = document.createElement("section");
      box.className = "drawing-strip";
      if (tabStop) box.setAttribute("tabindex", "0");
      const sizes = { clientWidth: 300, scrollHeight: 200, clientHeight: 200 };
      for (const [prop, value] of Object.entries(sizes)) Object.defineProperty(box, prop, { value });
      Object.defineProperty(box, "scrollWidth", {
        get: () => {
          measured.push(name);
          return scroll;
        },
      });
      box.checkVisibility = (options) => drawn.has(name) || !options?.contentVisibilityAuto;
      const card = document.createElement("li");
      card.className = "card";
      card.append(box);
      document.body.append(card);
      return box;
    };
    const boxes = [strip("a", 300, true), strip("b", 300, true), strip("c", 600, false)];
    const tabStops = () => boxes.map((box) => box.getAttribute("tabindex"));
    vi.stubGlobal("innerWidth", 390);
    try {
      syncScrollBoxes(document);
      expect(measured).toEqual(["a"]);
      expect(tabStops()).toEqual([null, "0", "0"]);
      drawn.add("b").add("c");
      syncScrollBoxes(document);
      expect(tabStops()).toEqual([null, null, "0"]);
      // From 900 px no strip scrolls, so none is measured or kept, drawn or not.
      drawn.clear();
      measured.length = 0;
      vi.stubGlobal("innerWidth", 900);
      syncScrollBoxes(document);
      expect(measured).toEqual([]);
      expect(tabStops()).toEqual([null, null, null]);
    } finally {
      vi.unstubAllGlobals();
      for (const box of boxes) box.parentElement?.remove();
    }
  });
});

describe("initThemeControls on a fabric note", () => {
  it("measures the notes' row and every scroll box before it writes anything", () => {
    const doc = makeDoc(
      `<!DOCTYPE html><html><body>${PREFS}<nav class="sheet-nav" style="padding-right: 20px"><a href="/a">A</a><a href="/b" aria-current="page">B</a></nav></body></html>`,
    );
    const log: string[] = [];
    const nav = doc.querySelector<HTMLElement>(".sheet-nav") as HTMLElement;
    const current = nav.querySelector<HTMLElement>("[aria-current]") as HTMLElement;
    nav.getBoundingClientRect = () => {
      log.push("read row");
      return { left: 0, right: 300 } as DOMRect;
    };
    current.getBoundingClientRect = () => {
      log.push("read link");
      return { left: 400 - nav.scrollLeft, right: 460 - nav.scrollLeft } as DOMRect;
    };
    loggedBox(doc, log, "table", { scroll: 900, client: 300 });
    // Any other write (the row's scroll, its mark, the controls shown) shows up as a mutation or a scroll.
    const observer = new MutationObserver(() => {});
    observer.observe(doc.documentElement, { subtree: true, attributes: true });
    let scrolled = 0;
    Object.defineProperty(nav, "scrollLeft", {
      configurable: true,
      get: () => scrolled,
      set: (v: number) => {
        log.push("write row");
        scrolled = v;
      },
    });
    const flushMutations = () => {
      for (const r of observer.takeRecords()) log.push(`write ${(r.target as Element).tagName}[${r.attributeName}]`);
    };
    const realPush = log.push.bind(log);
    log.push = (...entries: string[]) => {
      if (entries.some((entry) => entry.startsWith("read"))) flushMutations();
      return realPush(...entries);
    };

    initThemeControls(doc, { storage: emptyStorage(), timeZone: "Europe/London" });
    flushMutations();
    observer.disconnect();

    const firstWrite = log.findIndex((entry) => entry.startsWith("write"));
    expect(log.slice(0, firstWrite)).toEqual(["read row", "read link", "read table", "read table"]);
    expect(log.slice(firstWrite).filter((entry) => entry.startsWith("read"))).toEqual([]);
    expect(nav.scrollLeft).toBe(180);
    expect(nav.hasAttribute("data-scrolled")).toBe(true);
    expect(doc.querySelector<HTMLElement>(".table-wrap")?.getAttribute("tabindex")).toBe("0");
    expect(doc.querySelector<HTMLElement>('[data-controls="prefs"]')?.hidden).toBe(false);
  });
});

describe("the notes' row once fonts settle", () => {
  function rowWithFonts(fonts: object): { doc: Document; nav: HTMLElement; measured: () => number } {
    const doc = makeDoc(
      '<!DOCTYPE html><html><body><nav class="sheet-nav" style="padding-right: 20px"><a href="/a">A</a><a href="/b" aria-current="page">B</a></nav></body></html>',
    );
    Object.defineProperty(doc, "fonts", { configurable: true, value: fonts });
    const nav = doc.querySelector<HTMLElement>(".sheet-nav") as HTMLElement;
    const current = nav.querySelector<HTMLElement>("[aria-current]") as HTMLElement;
    let reads = 0;
    nav.getBoundingClientRect = () => ({ left: 0, right: 300 }) as DOMRect;
    current.getBoundingClientRect = () => {
      reads++;
      return { left: 210 - nav.scrollLeft, right: 270 - nav.scrollLeft } as DOMRect;
    };
    return { doc, nav, measured: () => reads };
  }

  const nextFrame = (doc: Document): Promise<void> =>
    new Promise((resolve) => (doc.defaultView ?? window).requestAnimationFrame(() => resolve()));

  it("are not measured again when the fonts had already loaded", async () => {
    const then = vi.fn();
    const { doc, measured } = rowWithFonts({ status: "loaded", ready: { then } });
    followSheetNav(doc);
    expect(measured()).toBe(1);
    await Promise.resolve();
    await nextFrame(doc);
    expect(then).not.toHaveBeenCalled();
    expect(measured()).toBe(1);
  });

  it("are measured again a frame after fonts still loading settle", async () => {
    let settle!: () => void;
    const ready = new Promise<void>((resolve) => {
      settle = resolve;
    });
    const { doc, measured } = rowWithFonts({ status: "loading", ready });
    followSheetNav(doc);
    expect(measured()).toBe(1);
    settle();
    await ready;
    // Not in the promise's own microtask, where its read would be one more layout; in the frame's, it shares that one.
    expect(measured()).toBe(1);
    await nextFrame(doc);
    expect(measured()).toBe(2);
  });
});
