import { describe, expect, it } from "vitest";
import { initListingControls } from "../src/scripts/controls-dom.ts";
import { initListing } from "../src/scripts/listing-dom.ts";
import type { StorageLike } from "../src/scripts/prefs.ts";
import { facetFixture } from "./facet-fixture.ts";
import { choices, openPanel } from "./pack-panel.ts";

function memoryStorage(): StorageLike {
  const data = new Map<string, string>();
  return {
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
  ${facetFixture([], 2)}
  <ul data-facet-list="backpacks">
    <li data-model="a" data-weight-g="500" data-vol="20" data-t="bultralight">A</li>
    <li data-model="b" data-weight-g="700" data-vol="30" data-t="bstructured">B</li>
  </ul>
  <section class="table-scroll" tabindex="0">
    <table data-sortable><thead><tr><th data-sort-key="weight">Weight</th></tr></thead>
    <tbody><tr><td data-sort-value="700">700 g</td></tr><tr><td data-sort-value="500">500 g</td></tr></tbody></table>
  </section>
</body></html>`;

const makeDoc = () => {
  const doc = new DOMParser().parseFromString(LISTING_HTML, "text/html");
  Object.defineProperty(doc, "defaultView", { value: window });
  history.replaceState(null, "", "/backpacks/uhmwpe");
  openPanel(doc);
  return doc;
};
const kind = (doc: Document, name: string) => {
  const button = choices(doc, "Kind of pack").find((b) => b.textContent?.startsWith(name));
  if (!button) throw Error(name);
  return button;
};
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const weights = (doc: Document) =>
  [...doc.querySelectorAll("tbody td")].map((td) => td.getAttribute("data-sort-value"));

describe("a build-class chip clicked while the table loads", () => {
  it("toggles the chip and filters the listing on that first click", async () => {
    const doc = makeDoc();
    const pending = deferred<{ initListing: typeof initListing }>();
    initListingControls(doc, {
      storage: memoryStorage(),
      session: memoryStorage(),
      loadListing: () => pending.promise,
    });
    doc.querySelector(".table-scroll")?.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    const chip = kind(doc, "Structured");
    chip.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    chip.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    pending.resolve({ initListing });
    await flush();
    expect(chip.getAttribute("aria-pressed")).toBe("true");
    expect(doc.querySelector<HTMLElement>('[data-model="a"]')?.hidden).toBe(true);
    expect(doc.querySelector<HTMLElement>('[data-model="b"]')?.hidden).toBe(false);
    chip.click();
    expect(chip.getAttribute("aria-pressed")).toBe("false");
    expect(doc.querySelector<HTMLElement>('[data-model="a"]')?.hidden).toBe(false);
  });
});

describe("every click while the island loads counts, not only the last (r19, P3)", () => {
  const start = () => {
    const doc = makeDoc();
    const pending = deferred<{ initListing: typeof initListing }>();
    initListingControls(doc, {
      storage: memoryStorage(),
      session: memoryStorage(),
      loadListing: () => pending.promise,
    });
    const click = (el: Element) => {
      el.dispatchEvent(new Event("pointerdown", { bubbles: true }));
      el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    };
    doc.querySelector(".table-scroll")?.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    const chip = (name: string) => kind(doc, name);
    const shown = () => [...doc.querySelectorAll<HTMLElement>("[data-model]")].filter((li) => !li.hidden).length;
    const mount = async () => {
      pending.resolve({ initListing });
      await flush();
    };
    return { doc, click, chip, shown, mount };
  };

  it("keeps both chips selected when two different chips are clicked before it mounts", async () => {
    const { click, chip, shown, mount } = start();
    click(chip("Structured"));
    click(chip("Ultralight"));
    expect(chip("Structured").getAttribute("aria-pressed")).toBe("true");
    expect(chip("Ultralight").getAttribute("aria-pressed")).toBe("true");
    await mount();
    expect(chip("Structured").getAttribute("aria-pressed")).toBe("true");
    expect(chip("Ultralight").getAttribute("aria-pressed")).toBe("true");
    expect(shown()).toBe(2);
    chip("Structured").click();
    expect(chip("Structured").getAttribute("aria-pressed")).toBe("false");
    expect(chip("Ultralight").getAttribute("aria-pressed")).toBe("true");
    expect(shown()).toBe(1);
  });

  it("leaves a chip clicked twice before it mounts unselected", async () => {
    const { click, chip, shown, mount } = start();
    click(chip("Structured"));
    click(chip("Structured"));
    expect(chip("Structured").getAttribute("aria-pressed")).toBe("false");
    await mount();
    expect(chip("Structured").getAttribute("aria-pressed")).toBe("false");
    expect(chip("Ultralight").getAttribute("aria-pressed")).toBe("false");
    expect(shown()).toBe(2);
  });

  it("keeps a chip and then a header clicked before it mounts: the filter and the sort", async () => {
    const { doc, click, chip, mount } = start();
    click(chip("Structured"));
    const th = doc.querySelector("th[data-sort-key]") as HTMLElement;
    click(th);
    await mount();
    expect(chip("Structured").getAttribute("aria-pressed")).toBe("true");
    expect(doc.querySelector<HTMLElement>('[data-model="a"]')?.hidden).toBe(true);
    expect(doc.querySelector<HTMLElement>('[data-model="b"]')?.hidden).toBe(false);
    expect(th.getAttribute("aria-sort")).toBe("ascending");
    expect(weights(doc)).toEqual(["500", "700"]);
  });

  it("keeps a header and then a chip clicked before it mounts: the sort and the filter", async () => {
    const { doc, click, chip, mount } = start();
    const th = doc.querySelector("th[data-sort-key]") as HTMLElement;
    click(th);
    click(chip("Structured"));
    await mount();
    expect(chip("Structured").getAttribute("aria-pressed")).toBe("true");
    expect(doc.querySelector<HTMLElement>('[data-model="a"]')?.hidden).toBe(true);
    expect(th.getAttribute("aria-sort")).toBe("ascending");
  });
});

describe("a sortable header once the island has mounted", () => {
  it("sorts on a click dispatched at the header cell itself (pointerdown on the cell before mount, up on the button)", async () => {
    const doc = makeDoc();
    initListing(doc);
    const th = doc.querySelector<HTMLElement>("th[data-sort-key]") as HTMLElement;
    th.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(th.getAttribute("aria-sort")).toBe("ascending");
    expect(weights(doc)).toEqual(["500", "700"]);
  });

  it("sorts exactly once on a click (or keyboard activation) of its button", () => {
    const doc = makeDoc();
    initListing(doc);
    const th = doc.querySelector<HTMLElement>("th[data-sort-key]") as HTMLElement;
    th.querySelector("button")?.click();
    expect(th.getAttribute("aria-sort")).toBe("ascending");
    th.querySelector("button")?.click();
    expect(th.getAttribute("aria-sort")).toBe("descending");
    expect(weights(doc)).toEqual(["700", "500"]);
  });
});

describe("tabbing into the comparison table's scroll area", () => {
  it("starts loading the island, so the header buttons exist before the next Tab", async () => {
    const doc = makeDoc();
    let loads = 0;
    initListingControls(doc, {
      storage: memoryStorage(),
      session: memoryStorage(),
      loadListing: async () => {
        loads += 1;
        return { initListing };
      },
    });
    doc.querySelector(".table-scroll")?.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    await flush();
    expect(loads).toBe(1);
    expect(doc.querySelector("th[data-sort-key] button")).not.toBeNull();
  });
});
