import type { JSX } from "@solidjs/web";
import { render } from "@solidjs/web";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BackpacksPage } from "../src/BackpacksPage.tsx";
import { PrefsControls } from "../src/Controls.tsx";
import { FABRIC_PAGES } from "../src/routes.ts";
import { BOOT_SCRIPT } from "../src/scripts/boot.ts";
import {
  initBootedBagControls,
  initBootedListingControls,
  initThemeControls,
  THEME_LABELS,
} from "../src/scripts/controls-dom.ts";
import { initListing } from "../src/scripts/listing-dom.ts";
import type { StorageLike } from "../src/scripts/prefs.ts";
import { THEME_KEY, UNITS_KEY } from "../src/scripts/prefs.ts";
import { facetFixture } from "./facet-fixture.ts";
import { CATALOGUE } from "./fixtures.ts";
import { choices, openPanel } from "./pack-panel.ts";
import { stubListingScript } from "./shipped-controls.ts";

function memoryStorage(initial: Record<string, string> = {}): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v);
    },
    removeItem: (k) => {
      data.delete(k);
    },
  };
}

function makeDoc(html: string): Document {
  return new DOMParser().parseFromString(html, "text/html");
}

function nextFrame(doc: Document): Promise<void> {
  return new Promise((resolve) => (doc.defaultView ?? window).requestAnimationFrame(() => resolve()));
}

function mountSolid(view: () => JSX.Element): { root: HTMLElement; done: () => void } {
  const root = document.createElement("div");
  document.body.append(root);
  const dispose = render(view, root);
  return {
    root,
    done: () => {
      dispose();
      root.remove();
    },
  };
}

describe("Solid control components", () => {
  it("render preferences and backpack filters hidden by default with labels and ARIA attributes", () => {
    const { root, done } = mountSolid(() => (
      <>
        <PrefsControls />
        <BackpacksPage fabric={FABRIC_PAGES[0]} models={CATALOGUE.models} drawings={{}} />
      </>
    ));
    try {
      const prefs = root.querySelector<HTMLElement>('[data-controls="prefs"]');
      const listing = root.querySelector<HTMLElement>("[data-facets]");
      expect(prefs?.hasAttribute("hidden")).toBe(true);
      expect(listing?.hasAttribute("hidden")).toBe(true);
      expect(prefs?.querySelectorAll("button[data-theme-cycle]")).toHaveLength(1);
      expect(prefs?.querySelector("[data-theme-cycle]")?.textContent).toBe("Theme: Auto");
      expect(prefs?.querySelector("[data-theme-cycle] [data-theme-label]")?.textContent).toBe("Auto");
      expect(prefs?.querySelector("[data-theme-status]")?.getAttribute("role")).toBe("status");
      expect(prefs?.querySelectorAll("[data-units-set]")).toHaveLength(2);
      openPanel(document);
      expect(listing?.querySelector("label[for='cj-sort']")).not.toBeNull();
      expect(choices(root, "Maker")).toHaveLength(2);
      expect(choices(root, "Fabric")).toHaveLength(3);
      const count = root.querySelector("[data-count]");
      expect(count?.getAttribute("role")).toBe("status");
      // The status role is implicitly polite unless aria-live overrides it.
      expect(count?.getAttribute("aria-live") ?? "polite").toBe("polite");
    } finally {
      done();
    }
  });
});

describe("controls DOM layer", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  const CONTENT_HTML = `<!DOCTYPE html><html lang="en"><body>
    <div data-controls="prefs" hidden>
      <button type="button" data-theme-set="system" aria-pressed="true">System</button>
      <button type="button" data-theme-set="light" aria-pressed="false">Light</button>
      <button type="button" data-theme-set="dark" aria-pressed="false">Dark</button>
      <button type="button" data-units-set="metric" aria-pressed="true">Metric</button>
      <button type="button" data-units-set="imperial" aria-pressed="false">Imperial</button>
    </div>
    <main>
      <span id="w-small" data-unit="g" data-i="12.0\u202foz">340 g</span>
      <span id="w-large" data-unit="g" data-i="2.72\u202flb">1 234 g</span>
      <span id="cap" class="litres">30 L</span>
      <span id="dim" data-unit="mm" data-i="18.9\u202fin">48 cm</span>
      <section class="table-scroll"><table></table></section>
    </main>
  </body></html>`;

  it("reveals prefs controls, toggles theme and units, persists to storage, and skips listing island on content pages", async () => {
    const doc = makeDoc(CONTENT_HTML);
    localStorage.setItem(THEME_KEY, "dark");
    localStorage.setItem(UNITS_KEY, "imperial");
    const requested = stubListingScript(async () => ({ initListing }));

    initBootedListingControls(doc);
    doc.querySelector(".table-scroll")?.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    await vi.dynamicImportSettled();

    expect(doc.querySelector<HTMLElement>('[data-controls="prefs"]')?.hidden).toBe(false);
    expect(doc.documentElement.dataset.theme).toBe("dark");
    expect(doc.documentElement.dataset.units).toBe("imperial");
    expect(doc.querySelector('[data-theme-set="dark"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(doc.querySelector('[data-units-set="imperial"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(doc.getElementById("w-small")?.textContent).toBe("12.0\u202foz");
    expect(doc.getElementById("w-large")?.textContent).toBe("2.72\u202flb");
    expect(doc.getElementById("cap")?.textContent).toBe("30 L");
    expect(doc.getElementById("dim")?.textContent).toBe("18.9\u202fin");
    expect(requested).not.toHaveBeenCalled();

    doc.querySelector<HTMLButtonElement>('[data-theme-set="system"]')?.click();
    doc.querySelector<HTMLButtonElement>('[data-units-set="metric"]')?.click();

    expect(doc.documentElement.dataset.theme).toBeUndefined();
    expect(doc.documentElement.dataset.units).toBeUndefined();
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
    expect(localStorage.getItem(UNITS_KEY)).toBe("metric");
    expect(doc.getElementById("w-small")?.textContent).toBe("340 g");
    expect(doc.getElementById("w-large")?.textContent).toBe("1 234 g");
    expect(doc.getElementById("cap")?.textContent).toBe("30 L");
    expect(doc.getElementById("dim")?.textContent).toBe("48 cm");
  });

  it("shows imperial by default in a United States time zone, and the reader's saved choice over it (units rule 7)", () => {
    const units = (timeZone: string, saved?: string) => {
      const doc = makeDoc(CONTENT_HTML);
      Object.defineProperty(doc, "readyState", { value: "interactive" });
      localStorage.clear();
      if (saved) localStorage.setItem(UNITS_KEY, saved);
      vi.stubGlobal("Temporal", { Now: { timeZoneId: () => timeZone } });
      // The page's inline snippet picks the units, and the controls that load after it keep them.
      new Function("document", BOOT_SCRIPT)(doc);
      initBootedBagControls(doc);
      return [doc.documentElement.dataset.units ?? "metric", doc.getElementById("w-large")?.textContent];
    };
    expect(units("America/Chicago")).toEqual(["imperial", "2.72\u202flb"]);
    expect(units("Europe/London")).toEqual(["metric", "1 234 g"]);
    expect(units("America/Chicago", "metric")).toEqual(["metric", "1 234 g"]);
    expect(units("Europe/London", "imperial")).toEqual(["imperial", "2.72\u202flb"]);
  });

  describe("the header's theme button", () => {
    const CYCLE_HTML = `<!DOCTYPE html><html lang="en"><body>
      <div data-controls="prefs" hidden>
        <button type="button" data-theme-cycle>Theme: <span data-theme-label>Auto</span></button>
        <span role="status" data-theme-status></span>
      </div>
    </body></html>`;
    const press = (doc: Document) => doc.querySelector<HTMLButtonElement>("[data-theme-cycle]")?.click();
    const state = (doc: Document) => ({
      theme: doc.documentElement.dataset.theme,
      name: doc.querySelector("[data-theme-cycle]")?.textContent,
      said: doc.querySelector("[data-theme-status]")?.textContent,
    });

    it("cycles Auto, Light, Dark and back, naming the choice, saving it and saying it", () => {
      const doc = makeDoc(CYCLE_HTML);
      const store = memoryStorage();
      initThemeControls(doc, { storage: store });
      expect(doc.querySelector<HTMLElement>('[data-controls="prefs"]')?.hidden).toBe(false);
      expect(state(doc)).toEqual({ theme: undefined, name: "Theme: Auto", said: "" });

      press(doc);
      expect(state(doc)).toEqual({ theme: "light", name: "Theme: Light", said: "Theme: Light" });
      expect(store.data.get(THEME_KEY)).toBe("light");

      press(doc);
      expect(state(doc)).toEqual({ theme: "dark", name: "Theme: Dark", said: "Theme: Dark" });
      expect(store.data.get(THEME_KEY)).toBe("dark");

      press(doc);
      expect(state(doc)).toEqual({ theme: undefined, name: "Theme: Auto", said: "Theme: Auto" });
      expect(store.data.has(THEME_KEY)).toBe(false);
    });

    it("starts from the saved theme, and ignores a malformed one", () => {
      const dark = makeDoc(CYCLE_HTML);
      initThemeControls(dark, { storage: memoryStorage({ [THEME_KEY]: "dark" }) });
      expect(state(dark)).toEqual({ theme: "dark", name: "Theme: Dark", said: "" });
      press(dark);
      expect(state(dark).theme).toBeUndefined();

      const malformed = makeDoc(CYCLE_HTML);
      initThemeControls(malformed, { storage: memoryStorage({ [THEME_KEY]: "neon" }) });
      expect(state(malformed)).toEqual({ theme: undefined, name: "Theme: Auto", said: "" });
    });

    it("works with storage blocked: the choice holds for the page", () => {
      const doc = makeDoc(CYCLE_HTML);
      initThemeControls(doc, { storage: null });
      press(doc);
      press(doc);
      expect(state(doc)).toEqual({ theme: "dark", name: "Theme: Dark", said: "Theme: Dark" });
    });
  });

  it("lazily loads the listing island on first interaction", async () => {
    const doc = makeDoc(`<!DOCTYPE html><html><body>
      <table data-sortable><thead><tr><th data-sort-key="weight"><button data-controls="listing" hidden>Weight</button></th></tr></thead></table>
    </body></html>`);
    const mounts = vi.fn();
    const requested = stubListingScript(async () => ({ initListing: mounts }));

    initBootedListingControls(doc);
    await vi.dynamicImportSettled();

    expect(requested).not.toHaveBeenCalled();
    expect(doc.querySelector<HTMLElement>('[data-controls="listing"]')?.hidden).toBe(false);
    const button = doc.querySelector("button");
    button?.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    button?.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    await vi.dynamicImportSettled();
    expect(requested).toHaveBeenCalledTimes(1);
    expect(mounts).toHaveBeenCalledTimes(1);
  });
});

describe("listing DOM island", () => {
  const LISTING_HTML = `<!DOCTYPE html><html lang="en"><body>
    ${facetFixture(["Alpha", "Beta"], 3)}
    <ol data-facet-list="backpacks">
      <li data-model="alpha-light" data-weight-g="520" data-vol="22" data-t="malpha fuhmwpe">Alpha Light</li>
      <li data-model="beta-mid" data-weight-g="812" data-vol="30" data-t="mbeta fx-pac">Beta Mid</li>
      <li data-model="alpha-heavy" data-weight-g="1234" data-vol="35" data-t="malpha fuhmwpe">Alpha Heavy</li>
    </ol>
    <div class="table-scroll"><table data-sortable>
      <thead>
        <tr>
          <th data-sort-key="name">Build</th>
          <th data-sort-key="weight">Weight</th>
        </tr>
      </thead>
      <tbody>
        <tr data-model="alpha-heavy"><td data-sort-value="Alpha Heavy">Alpha Heavy</td><td data-sort-value="1234">1.23 kg</td></tr>
        <tr data-model="alpha-light"><td data-sort-value="Alpha Light">Alpha Light</td><td data-sort-value="520">520 g</td></tr>
        <tr data-model="beta-mid"><td data-sort-value="Beta Mid">Beta Mid</td><td data-sort-value="812">812 g</td></tr>
      </tbody>
    </table></div>
  </body></html>`;

  it("populates maker/fabric filters, reorders real DOM cards, syncs table visibility, and sorts sortable columns", () => {
    const doc = makeDoc(LISTING_HTML);
    initListing(doc);

    Object.defineProperty(doc, "defaultView", { value: window });
    openPanel(doc);
    const sort = doc.querySelector<HTMLSelectElement>("#cj-sort");
    const maker = choices(doc, "Maker");
    const reset = [...doc.querySelectorAll("button")].find((b) => b.textContent === "Reset filters");
    const status = doc.querySelector("[data-count]");
    if (!sort || !reset || !status) throw Error("missing controls");
    expect(maker.map((b) => b.textContent)).toEqual(["Alpha (2)", "Beta (1)"]);
    expect(choices(doc, "Fabric").map((b) => b.textContent)).toEqual(["UHMWPE (2)", "X-Pac (1)"]);
    expect(status.textContent).toBe("3 backpacks");

    sort.value = "weight-desc";
    sort.dispatchEvent(new Event("change"));
    const orderDesc = [...doc.querySelectorAll<HTMLElement>('[data-facet-list="backpacks"] [data-model]')].map(
      (el) => el.dataset.model,
    );
    expect(orderDesc).toEqual(["alpha-heavy", "beta-mid", "alpha-light"]);
    expect(status.textContent).toBe("3 backpacks · Weight: heaviest first");

    maker[0]?.click();
    const visibleCards = [...doc.querySelectorAll<HTMLElement>('[data-facet-list="backpacks"] [data-model]')]
      .filter((el) => !el.hidden)
      .map((el) => el.dataset.model);
    expect(visibleCards).toEqual(["alpha-heavy", "alpha-light"]);
    expect(reset.hidden).toBe(false);
    expect(status.textContent).toBe("2 of 3 backpacks · Weight: heaviest first");

    const visibleRows = [...doc.querySelectorAll<HTMLTableRowElement>("table[data-sortable] tbody tr")]
      .filter((r) => !r.hidden)
      .map((r) => r.dataset.model);
    expect(visibleRows).toEqual(["alpha-heavy", "alpha-light"]);

    reset.click();
    expect(reset.hidden).toBe(true);
    expect(status.textContent).toBe("3 backpacks · Weight: heaviest first");

    const weightBtn = doc.querySelector<HTMLButtonElement>('th[data-sort-key="weight"] button');
    expect(weightBtn).not.toBeNull();
    weightBtn?.click();
    expect(doc.querySelector('th[data-sort-key="weight"]')?.getAttribute("aria-sort")).toBe("ascending");
    expect(
      [...doc.querySelectorAll<HTMLTableRowElement>("table[data-sortable] tbody tr")].map((r) => r.dataset.model),
    ).toEqual(["alpha-light", "beta-mid", "alpha-heavy"]);
    expect(doc.querySelector("[data-table-status]")?.textContent).toBe("Sorted by Weight, ascending.");
    expect(status.textContent).toBe("3 backpacks · Weight: heaviest first");

    weightBtn?.click();
    expect(doc.querySelector('th[data-sort-key="weight"]')?.getAttribute("aria-sort")).toBe("descending");
    expect(
      [...doc.querySelectorAll<HTMLTableRowElement>("table[data-sortable] tbody tr")].map((r) => r.dataset.model),
    ).toEqual(["alpha-heavy", "beta-mid", "alpha-light"]);
    expect(doc.querySelector("[data-table-status]")?.textContent).toBe("Sorted by Weight, descending.");
    expect(status.textContent).toBe("3 backpacks · Weight: heaviest first");
  });
});

describe("theme changes run no colour transition", () => {
  const HTML = `<!DOCTYPE html><html lang="en" data-theme="light"><body>
    <div data-controls="prefs" hidden><button type="button" data-theme-cycle>Theme</button></div>
  </body></html>`;

  function framedDoc(stored: Record<string, string>) {
    const doc = makeDoc(HTML);
    const queued: FrameRequestCallback[] = [];
    const system = new EventTarget();
    const view = Object.assign(new EventTarget(), {
      requestAnimationFrame: (cb: FrameRequestCallback) => queued.push(cb),
      matchMedia: vi.fn(() => system),
    });
    Object.defineProperty(doc, "defaultView", { value: view });
    const store = memoryStorage(stored);
    initThemeControls(doc, { storage: store });
    return {
      doc,
      store,
      view,
      system,
      held: () => doc.documentElement.classList.contains("theme-switching"),
      frame: () => {
        for (const cb of queued.splice(0)) cb(0);
      },
      press: () => doc.querySelector<HTMLButtonElement>("[data-theme-cycle]")?.click(),
    };
  }

  it("holds the class from before the new theme applies until two frames later", () => {
    const { doc, held, frame, press } = framedDoc({ [THEME_KEY]: "light" });
    expect(held()).toBe(false);
    const root = doc.documentElement;
    const add = vi.spyOn(root.classList, "add").mockImplementationOnce((...names) => {
      expect(root.dataset.theme).toBe("light");
      root.className = names.join(" ");
    });
    press();
    expect(add).toHaveBeenCalledWith("theme-switching");
    expect(root.dataset.theme).toBe("dark");
    expect(held()).toBe(true);
    frame();
    expect(held()).toBe(true);
    frame();
    expect(held()).toBe(false);
  });

  it("restarts the two frames when the theme changes again before they pass", () => {
    const { held, frame, press } = framedDoc({ [THEME_KEY]: "light" });
    press();
    frame();
    press();
    frame();
    expect(held()).toBe(true);
    frame();
    expect(held()).toBe(false);
  });

  it("does the same when the system theme changes under Auto, and ignores system changes under a fixed theme", () => {
    const { view, system, held, frame } = framedDoc({});
    expect(view.matchMedia).toHaveBeenCalledWith("(prefers-color-scheme: dark)");
    // Flush initial sync hold so the next assertion proves the media-query listener triggers it.
    frame();
    frame();
    expect(held()).toBe(false);
    system.dispatchEvent(new Event("change"));
    expect(held()).toBe(true);
    frame();
    frame();
    expect(held()).toBe(false);

    const fixed = framedDoc({ [THEME_KEY]: "light" });
    fixed.system.dispatchEvent(new Event("change"));
    expect(fixed.held()).toBe(false);
  });

  it("does the same when a page restored from the back-forward cache takes a theme chosen elsewhere", () => {
    const { store, view, held, frame } = framedDoc({ [THEME_KEY]: "light" });
    const restore = () => view.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
    restore();
    expect(held()).toBe(false);
    store.setItem(THEME_KEY, "dark");
    restore();
    expect(held()).toBe(true);
    frame();
    frame();
    expect(held()).toBe(false);
  });
});

describe("the fabric notes row", () => {
  beforeEach(() => localStorage.clear());

  function row(left: number, right: number): HTMLElement {
    const doc = makeDoc(
      '<!DOCTYPE html><html><body><nav class="sheet-nav" style="padding-right: 20px"><a href="/a">A</a><a href="/b" aria-current="page">B</a></nav></body></html>',
    );
    const nav = doc.querySelector<HTMLElement>(".sheet-nav") as HTMLElement;
    const box = (l: number, r: number) => () => ({ left: l, right: r }) as DOMRect;
    nav.getBoundingClientRect = box(0, 300);
    (nav.querySelector("[aria-current]") as HTMLElement).getBoundingClientRect = box(left, right);
    return nav;
  }

  const scrolled = (left: number, right: number): number => {
    const nav = row(left, right);
    initThemeControls(nav.ownerDocument);
    return nav.scrollLeft;
  };

  it("scrolls an off-screen current link into view, clear of the fade", () => {
    expect(scrolled(400, 460)).toBe(180);
    expect(scrolled(250, 290)).toBe(10);
  });

  it("scrolls a focused link cut off at either end fully into view", () => {
    const nav = row(100, 160);
    initThemeControls(nav.ownerDocument);
    const link = nav.querySelector("a") as HTMLElement;
    const focus = (left: number, right: number): number => {
      nav.scrollLeft = 100;
      const moved = () => nav.scrollLeft - 100;
      link.getBoundingClientRect = () => ({ left: left - moved(), right: right - moved() }) as DOMRect;
      link.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
      return nav.scrollLeft - 100;
    };
    expect(focus(-23, 37)).toBe(-43);
    expect(focus(270, 330)).toBe(50);
    expect(focus(0, 60)).toBe(-20);
    expect(focus(20, 80)).toBe(0);
  });

  it("marks the row while it is scrolled from its start, so the stylesheet fades that end", () => {
    const nav = row(400, 460);
    initThemeControls(nav.ownerDocument);
    expect(nav.hasAttribute("data-scrolled")).toBe(true);
    nav.scrollLeft = 0;
    nav.dispatchEvent(new Event("scroll"));
    expect(nav.hasAttribute("data-scrolled")).toBe(false);
    nav.scrollLeft = 12;
    nav.dispatchEvent(new Event("scroll"));
    expect(nav.hasAttribute("data-scrolled")).toBe(true);
  });

  it("does not mark a row that opens at its start", () => {
    const nav = row(100, 160);
    initThemeControls(nav.ownerDocument);
    expect(nav.hasAttribute("data-scrolled")).toBe(false);
  });

  it("leaves the row alone when the current link is already clear of the fade", () => {
    expect(scrolled(100, 160)).toBe(0);
  });

  it("reveals an already-focused fabric link on load instead of scrolling it off-screen to current", () => {
    const nav = row(640, 692);
    const first = nav.querySelector("a") as HTMLElement;
    first.getBoundingClientRect = () => ({ left: 0, right: 56 }) as DOMRect;
    first.focus();
    initThemeControls(nav.ownerDocument);
    expect(nav.scrollLeft).toBe(0);
  });

  it("does not scroll a fabric link out from under a pointer press", () => {
    const nav = row(100, 160);
    initThemeControls(nav.ownerDocument);
    const link = nav.querySelector("a") as HTMLElement;
    nav.scrollLeft = 0;
    link.getBoundingClientRect = () => ({ left: 260 - nav.scrollLeft, right: 320 - nav.scrollLeft }) as DOMRect;
    nav.ownerDocument.dispatchEvent(new Event("pointerdown"));
    link.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    expect(nav.scrollLeft).toBe(0);
    nav.ownerDocument.dispatchEvent(new Event("pointerup"));
    nav.ownerDocument.dispatchEvent(new Event("keydown"));
    link.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    expect(nav.scrollLeft).toBe(40);
  });

  it("leaves a pointer-focused link in place if pressed before startup", () => {
    const opensAt = (focusVisible: boolean): number => {
      const doc = makeDoc(
        '<!DOCTYPE html><html><body><nav class="sheet-nav" style="padding-right: 20px"><a href="/a">A</a><a href="/b" aria-current="page">B</a></nav></body></html>',
      );
      const nav = doc.querySelector<HTMLElement>(".sheet-nav") as HTMLElement;
      const first = nav.querySelector("a") as HTMLElement;
      const current = nav.querySelector<HTMLElement>("[aria-current]") as HTMLElement;
      nav.getBoundingClientRect = () => ({ left: 0, right: 300 }) as DOMRect;
      first.getBoundingClientRect = () => ({ left: 260 - nav.scrollLeft, right: 320 - nav.scrollLeft }) as DOMRect;
      current.getBoundingClientRect = () => ({ left: 640 - nav.scrollLeft, right: 692 - nav.scrollLeft }) as DOMRect;
      const origMatches = first.matches.bind(first);
      first.matches = ((sel: string) =>
        sel === ":focus-visible" ? focusVisible : origMatches(sel)) as typeof first.matches;
      Object.defineProperty(doc, "activeElement", { configurable: true, value: first });
      initThemeControls(doc);
      return nav.scrollLeft;
    };
    expect(opensAt(false)).toBe(0);
    expect(opensAt(true)).toBe(40);
  });

  it("re-checks the initial reveal after fonts settle unless the visitor already scrolled", async () => {
    let settle!: () => void;
    const ready = new Promise<void>((resolve) => {
      settle = resolve;
    });
    const doc = makeDoc(
      '<!DOCTYPE html><html><body><nav class="sheet-nav" style="padding-right: 20px"><a href="/a">A</a><a href="/b" aria-current="page">B</a></nav></body></html>',
    );
    Object.defineProperty(doc, "fonts", { configurable: true, value: { ready } });
    const nav = doc.querySelector<HTMLElement>(".sheet-nav") as HTMLElement;
    const current = nav.querySelector<HTMLElement>("[aria-current]") as HTMLElement;
    let right = 270;
    nav.getBoundingClientRect = () => ({ left: 0, right: 300 }) as DOMRect;
    current.getBoundingClientRect = () =>
      ({ left: right - 60 - nav.scrollLeft, right: right - nav.scrollLeft }) as DOMRect;
    initThemeControls(doc);
    expect(nav.scrollLeft).toBe(0);
    right = 310;
    settle();
    await ready;
    expect(nav.scrollLeft).toBe(0);
    await nextFrame(doc);
    expect(nav.scrollLeft).toBe(30);
  });

  it("does not override visitor scrolling when fonts settle", async () => {
    let settle!: () => void;
    const ready = new Promise<void>((resolve) => {
      settle = resolve;
    });
    const doc = makeDoc(
      '<!DOCTYPE html><html><body><nav class="sheet-nav" style="padding-right: 20px"><a href="/a">A</a><a href="/b" aria-current="page">B</a></nav></body></html>',
    );
    Object.defineProperty(doc, "fonts", { configurable: true, value: { ready } });
    const nav = doc.querySelector<HTMLElement>(".sheet-nav") as HTMLElement;
    const current = nav.querySelector<HTMLElement>("[aria-current]") as HTMLElement;
    let right = 270;
    nav.getBoundingClientRect = () => ({ left: 0, right: 300 }) as DOMRect;
    current.getBoundingClientRect = () =>
      ({ left: right - 60 - nav.scrollLeft, right: right - nav.scrollLeft }) as DOMRect;
    initThemeControls(doc);
    nav.scrollLeft = 50;
    nav.dispatchEvent(new Event("scroll"));
    right = 310;
    settle();
    await ready;
    await nextFrame(doc);
    expect(nav.scrollLeft).toBe(50);
  });
});

describe("booted controls parity and late-card unit sync", () => {
  it("matches general controls on keys, theme cycle labels, transition hold and syncs late cards on doc visibility event", () => {
    const doc = makeDoc(
      `<!DOCTYPE html><html data-units="imperial"><body>
        <div data-controls="prefs" hidden>
          <button data-theme-cycle><span data-theme-label>Auto</span></button>
          <span data-theme-status></span>
          <button data-theme-set="system" aria-pressed="false">System</button>
          <button data-theme-set="dark" aria-pressed="false">Dark</button>
          <button data-units-set="metric" aria-pressed="false">Metric</button>
          <button data-units-set="imperial" aria-pressed="false">Imperial</button>
        </div>
        <ol class="cards" data-facet-list="backpacks"></ol>
      </body></html>`,
    );
    const view = doc.defaultView as Window & typeof globalThis;
    const queued: FrameRequestCallback[] = [];
    view.requestAnimationFrame = (cb) => {
      queued.push(cb);
      return queued.length;
    };
    view.matchMedia = () => ({ addEventListener: () => {} }) as unknown as MediaQueryList;
    localStorage.clear();
    try {
      initBootedListingControls(doc, "America/New_York");
      expect(doc.documentElement.dataset.units).toBe("imperial");
      expect(doc.querySelector('[data-units-set="imperial"]')?.getAttribute("aria-pressed")).toBe("true");
      expect(doc.querySelector<HTMLElement>('[data-controls="prefs"]')?.hidden).toBe(false);

      // Theme cycling matches THEME_LABELS, THEME_KEY and two-frame theme-switching hold.
      const cycle = doc.querySelector<HTMLButtonElement>("[data-theme-cycle]") as HTMLButtonElement;
      const label = doc.querySelector<HTMLElement>("[data-theme-label]") as HTMLElement;
      const status = doc.querySelector<HTMLElement>("[data-theme-status]") as HTMLElement;
      for (const expected of ["light", "dark", "system"] as const) {
        cycle.click();
        expect(label.textContent).toBe(THEME_LABELS[expected]);
        expect(status.textContent).toBe(`Theme: ${THEME_LABELS[expected]}`);
        expect(localStorage.getItem(THEME_KEY)).toBe(expected === "system" ? null : expected);
        expect(doc.documentElement.classList.contains("theme-switching")).toBe(true);
        for (const cb of queued.splice(0)) cb(0);
        expect(doc.documentElement.classList.contains("theme-switching")).toBe(true);
        for (const cb of queued.splice(0)) cb(0);
        expect(doc.documentElement.classList.contains("theme-switching")).toBe(false);
      }

      // Direct [data-theme-set] buttons also work on booted listing controls.
      doc.querySelector<HTMLButtonElement>('[data-theme-set="dark"]')?.click();
      expect(doc.documentElement.dataset.theme).toBe("dark");
      expect(doc.querySelector('[data-theme-set="dark"]')?.getAttribute("aria-pressed")).toBe("true");
      doc.querySelector<HTMLButtonElement>('[data-theme-set="system"]')?.click();
      expect(doc.documentElement.dataset.theme).toBeUndefined();
      expect(doc.querySelector('[data-theme-set="system"]')?.getAttribute("aria-pressed")).toBe("true");

      // Late-inserted card spans take imperial when large-list dispatches contentvisibilityautostatechange on doc.
      const card = doc.createElement("li");
      card.innerHTML = '<span data-unit="g" data-i="1.50 lb">680 g</span>';
      doc.querySelector("ol")?.append(card);
      doc.dispatchEvent(new view.Event("contentvisibilityautostatechange"));
      const span = card.querySelector<HTMLElement>("[data-i]") as HTMLElement;
      expect(span.textContent).toBe("1.50 lb");
      expect(span.dataset.m).toBe("680 g");

      // Switching back to metric persists UNITS_KEY and restores the late card's original text.
      doc.querySelector<HTMLButtonElement>('[data-units-set="metric"]')?.click();
      expect(localStorage.getItem(UNITS_KEY)).toBe("metric");
      expect(span.textContent).toBe("680 g");

      // Booted bag controls stay in lockstep on the same keys and labels.
      const bagDoc = makeDoc(
        '<!DOCTYPE html><html><body><div data-controls="prefs" hidden><button data-theme-cycle><span data-theme-label>Auto</span></button></div></body></html>',
      );
      (bagDoc.defaultView as Window & typeof globalThis).matchMedia = () =>
        ({ addEventListener: () => {} }) as unknown as MediaQueryList;
      initBootedBagControls(bagDoc);
      bagDoc.querySelector<HTMLButtonElement>("[data-theme-cycle]")?.click();
      expect(bagDoc.querySelector("[data-theme-label]")?.textContent).toBe(THEME_LABELS.light);
      expect(localStorage.getItem(THEME_KEY)).toBe("light");
    } finally {
      localStorage.clear();
    }
  });

  it("falls back to the timezone default on persisted pageshow when a saved imperial preference is removed", () => {
    const doc = makeDoc(
      `<!DOCTYPE html><html data-units="imperial"><body>
        <div data-controls="prefs" hidden>
          <button data-units-set="metric" aria-pressed="false">Metric</button>
          <button data-units-set="imperial" aria-pressed="true">Imperial</button>
        </div>
        <ol class="cards" data-facet-list="backpacks">
          <li><span id="w" data-unit="g" data-i="1.50 lb" data-m="680 g">1.50 lb</span></li>
        </ol>
      </body></html>`,
    );
    const view = doc.defaultView as Window & typeof globalThis;
    view.matchMedia = () => ({ addEventListener: () => {} }) as unknown as MediaQueryList;
    localStorage.clear();
    localStorage.setItem(UNITS_KEY, "imperial");
    try {
      initBootedListingControls(doc, "Europe/London");
      expect(doc.documentElement.dataset.units).toBe("imperial");
      expect(doc.getElementById("w")?.textContent).toBe("1.50 lb");

      localStorage.removeItem(UNITS_KEY);
      const restored = new view.Event("pageshow");
      Object.defineProperty(restored, "persisted", { value: true });
      view.dispatchEvent(restored);

      expect(doc.documentElement.dataset.units).toBeUndefined();
      expect(doc.getElementById("w")?.textContent).toBe("680 g");
      expect(doc.querySelector('[data-units-set="metric"]')?.getAttribute("aria-pressed")).toBe("true");
      expect(doc.querySelector('[data-units-set="imperial"]')?.getAttribute("aria-pressed")).toBe("false");

      doc.querySelector<HTMLButtonElement>('[data-units-set="imperial"]')?.click();
      expect(doc.documentElement.dataset.units).toBe("imperial");
      localStorage.setItem(UNITS_KEY, "furlongs");
      view.dispatchEvent(restored);
      expect(doc.documentElement.dataset.units).toBeUndefined();
      expect(doc.getElementById("w")?.textContent).toBe("680 g");
    } finally {
      localStorage.clear();
    }
  });
});
