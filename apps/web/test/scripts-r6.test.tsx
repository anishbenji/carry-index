import { render } from "@solidjs/web";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ListingPage } from "../src/pages.tsx";
import { applyUnits, ISLAND_RELOAD_KEY, initListingControls } from "../src/scripts/controls-dom.ts";
import { initListing } from "../src/scripts/listing-dom.ts";
import type { StorageLike } from "../src/scripts/prefs.ts";
import { CATALOGUE } from "./fixtures.ts";

/** Fixes from the gate review of 4e5d8e1. */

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

const LISTING_HTML = `<!DOCTYPE html><html><body>
  <section data-controls="listing" hidden><select data-sort-select><option value="weight-asc">Lightest</option></select></section>
  <table data-sortable><thead><tr><th data-sort-key="weight">Weight</th></tr></thead>
  <tbody><tr data-model="a"><td data-sort-value="500">500 g</td></tr></tbody></table>
</body></html>`;

const makeDoc = (html: string) => new DOMParser().parseFromString(html, "text/html");
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("the first table-sort click while the island loads", () => {
  it("is kept and handed to the island once it mounts", async () => {
    const doc = makeDoc(LISTING_HTML);
    const pending = deferred<{ initListing: (doc: Document, trigger?: EventTarget | null) => void }>();
    const mounted = vi.fn();
    initListingControls(doc, {
      storage: memoryStorage(),
      session: memoryStorage(),
      loadListing: () => pending.promise,
    });
    const th = doc.querySelector("th") as HTMLElement;
    // A mouse click: pointerdown starts the import, the click lands before it resolves.
    th.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    th.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    pending.resolve({ initListing: mounted });
    await flush();
    expect(mounted).toHaveBeenCalledWith(doc, th);
  });
});

describe("a listing island chunk that fails to load (a deploy replaced it)", () => {
  const LISTING = makeDoc(LISTING_HTML).documentElement.outerHTML;

  it("reloads the page once, remembering that it did", async () => {
    const doc = makeDoc(LISTING);
    const session = memoryStorage();
    const reload = vi.fn();
    initListingControls(doc, {
      storage: memoryStorage(),
      session,
      reload,
      loadListing: () => Promise.reject(new Error("chunk gone")),
    });
    doc.querySelector("select")?.dispatchEvent(new Event("focusin", { bubbles: true }));
    await flush();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(session.data.get(ISLAND_RELOAD_KEY)).toBe("1");
  });

  it("hides the listing controls instead of reloading again when the reloaded page fails too", async () => {
    const doc = makeDoc(LISTING);
    const reload = vi.fn();
    initListingControls(doc, {
      storage: memoryStorage(),
      session: memoryStorage({ [ISLAND_RELOAD_KEY]: "1" }),
      reload,
      loadListing: () => Promise.reject(new Error("chunk gone")),
    });
    const controls = doc.querySelector<HTMLElement>('[data-controls="listing"]');
    expect(controls?.hidden).toBe(false);
    doc.querySelector("select")?.dispatchEvent(new Event("focusin", { bubbles: true }));
    await flush();
    expect(reload).not.toHaveBeenCalled();
    expect(controls?.hidden).toBe(true);
  });

  it("forgets an earlier reload once the island loads, so a later deploy can reload again", async () => {
    const doc = makeDoc(LISTING);
    const session = memoryStorage({ [ISLAND_RELOAD_KEY]: "1" });
    initListingControls(doc, {
      storage: memoryStorage(),
      session,
      loadListing: async () => ({ initListing: vi.fn() }),
    });
    doc.querySelector("select")?.dispatchEvent(new Event("focusin", { bubbles: true }));
    await flush();
    expect(session.data.has(ISLAND_RELOAD_KEY)).toBe(false);
  });

  it("still hides the controls, and never loops, when session storage is unavailable", async () => {
    const doc = makeDoc(LISTING);
    const reload = vi.fn();
    initListingControls(doc, {
      storage: memoryStorage(),
      session: null,
      reload,
      loadListing: () => Promise.reject(new Error("chunk gone")),
    });
    doc.querySelector("select")?.dispatchEvent(new Event("focusin", { bubbles: true }));
    await flush();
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
        <ListingPage
          models={CATALOGUE.models}
          section={CATALOGUE.section}
          references={CATALOGUE.references}
          drawings={{}}
        />
      ),
      doc.body,
    );
    initListing(doc);
    const rates = () =>
      [...doc.querySelectorAll("#table tbody td:nth-child(5)")].map((cell) => [
        Number(cell.getAttribute("data-sort-value")),
        Number(cell.getAttribute("data-sort-max") ?? cell.getAttribute("data-sort-value")),
      ]);
    const head = doc.querySelector<HTMLElement>('#table th[data-sort-key="gpl"]');
    const status = doc.querySelector("[data-table-status]");

    applyUnits(doc, "imperial");
    head?.querySelector("button")?.click();
    expect(head?.getAttribute("aria-sort")).toBe("ascending");
    // Litres per pound ascending is grams per litre descending.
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

    // Units rule 3: the switch never changes an order. The rows stay; grams per litre runs the other way to litres
    // per pound, so the arrow and the announcement turn round.
    applyUnits(doc, "metric");
    await flush();
    expect(rates()).toEqual([
      [46.3, 46.3],
      [27.1, 41.1],
    ]);
    expect(head?.getAttribute("aria-sort")).toBe("descending");
    expect(status?.textContent).toBe("Grams per litre, highest first.");

    // Setting the same units again changes nothing.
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
