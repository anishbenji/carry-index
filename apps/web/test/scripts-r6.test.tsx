import { render } from "@solidjs/web";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BackpacksPage } from "../src/BackpacksPage.tsx";
import { FABRIC_PAGES } from "../src/routes.ts";
import { metricNums } from "../src/scripts/comparison-marks-dom.ts";

import { applyUnits, ISLAND_RELOAD_KEY, initBootedListingControls } from "../src/scripts/controls-dom.ts";
import { initListing } from "../src/scripts/listing-dom.ts";
import { CATALOGUE } from "./fixtures.ts";
import { blockStorage, stubListingScript } from "./shipped-controls.ts";

const LISTING_HTML = `<!DOCTYPE html><html><body>
  <table data-sortable><thead><tr><th data-sort-key="weight"><button data-controls="listing" hidden>Weight</button></th></tr></thead>
  <tbody><tr data-model="a"><td data-sort-value="500">500 g</td></tr></tbody></table>
</body></html>`;

const makeDoc = (html: string) => new DOMParser().parseFromString(html, "text/html");
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("a listing island chunk that fails to load (a deploy replaced it)", () => {
  const LISTING = makeDoc(LISTING_HTML).documentElement.outerHTML;
  const chunkGone = () => stubListingScript(() => Promise.reject(new Error("chunk gone")));
  const stubReload = (doc: Document) => {
    const reload = vi.fn();
    const view = Object.assign(new EventTarget(), { matchMedia: () => new EventTarget(), location: { reload } });
    Object.defineProperty(doc, "defaultView", { value: view });
    return reload;
  };

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it("reloads the page once, remembering that it did", async () => {
    const doc = makeDoc(LISTING);
    const reload = stubReload(doc);
    chunkGone();
    initBootedListingControls(doc);
    doc.querySelector("button")?.dispatchEvent(new Event("focusin", { bubbles: true }));
    await vi.dynamicImportSettled();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(ISLAND_RELOAD_KEY)).toBe("1");
  });

  it("hides the listing controls instead of reloading again when the reloaded page fails too", async () => {
    const doc = makeDoc(LISTING);
    const reload = stubReload(doc);
    sessionStorage.setItem(ISLAND_RELOAD_KEY, "1");
    chunkGone();
    initBootedListingControls(doc);
    const controls = doc.querySelector<HTMLElement>('[data-controls="listing"]');
    expect(controls?.hidden).toBe(false);
    doc.querySelector("button")?.dispatchEvent(new Event("focusin", { bubbles: true }));
    await vi.dynamicImportSettled();
    expect(reload).not.toHaveBeenCalled();
    expect(controls?.hidden).toBe(true);
  });

  it("forgets an earlier reload once the island loads, so a later deploy can reload again", async () => {
    const doc = makeDoc(LISTING);
    sessionStorage.setItem(ISLAND_RELOAD_KEY, "1");
    stubListingScript(async () => ({ initListing: vi.fn() }));
    initBootedListingControls(doc);
    doc.querySelector("button")?.dispatchEvent(new Event("focusin", { bubbles: true }));
    await vi.dynamicImportSettled();
    expect(sessionStorage.getItem(ISLAND_RELOAD_KEY)).toBeNull();
  });

  it("still hides the controls, and never loops, when session storage is unavailable", async () => {
    const doc = makeDoc(LISTING);
    const reload = stubReload(doc);
    blockStorage("sessionStorage");
    chunkGone();
    initBootedListingControls(doc);
    doc.querySelector("button")?.dispatchEvent(new Event("focusin", { bubbles: true }));
    await vi.dynamicImportSettled();
    expect(reload).not.toHaveBeenCalled();
    expect(doc.querySelector<HTMLElement>('[data-controls="listing"]')?.hidden).toBe(true);
  });
});

describe("sorting by weight per volume in imperial", () => {
  let dispose: (() => void) | undefined;
  afterEach(() => {
    dispose?.();
    dispose = undefined;
  });

  it("sorts litres per pound in the shown direction, and keeps the rows in place when the units switch", async () => {
    const doc = document.implementation.createHTMLDocument("listing");
    dispose = render(
      () => (
        <BackpacksPage
          fabric={FABRIC_PAGES[0]}
          models={CATALOGUE.models}
          references={CATALOGUE.references}
          drawings={{}}
        />
      ),
      doc.body,
    );
    initListing(doc);
    const rates = () =>
      [...doc.querySelectorAll("#table tbody td:nth-child(5)")].map((cell) => {
        const nums = metricNums(cell).map(Number);
        return [nums[0], nums.at(-1)];
      });
    const head = doc.querySelector<HTMLElement>('#table th[data-sort-key="gpl"]');
    const status = doc.querySelector("[data-table-status]");

    applyUnits(doc, "imperial");
    head?.querySelector("button")?.click();
    expect(head?.getAttribute("aria-sort")).toBe("ascending");
    expect(rates()).toEqual([
      [46.3, 46.3],
      [27.1, 41.1],
    ]);
    expect(status?.textContent).toBe("Litres per pound, lowest first.");

    head?.querySelector("button")?.click();
    expect(head?.getAttribute("aria-sort")).toBe("descending");
    expect(status?.textContent).toBe("Litres per pound, highest first.");

    head?.querySelector("button")?.click();
    expect(head?.getAttribute("aria-sort")).toBe("ascending");

    applyUnits(doc, "metric");
    await flush();
    expect(rates()).toEqual([
      [46.3, 46.3],
      [27.1, 41.1],
    ]);
    expect(head?.getAttribute("aria-sort")).toBe("descending");
    expect(status?.textContent).toBe("Grams per litre, highest first.");

    applyUnits(doc, "metric");
    await flush();
    expect(head?.getAttribute("aria-sort")).toBe("descending");
    applyUnits(doc, "imperial");
    await flush();
    expect(rates()).toEqual([
      [46.3, 46.3],
      [27.1, 41.1],
    ]);
    expect(head?.getAttribute("aria-sort")).toBe("ascending");
    expect(status?.textContent).toBe("Litres per pound, lowest first.");
  });
});
