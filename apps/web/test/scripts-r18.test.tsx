import { describe, expect, it } from "vitest";
import { initListingControls } from "../src/scripts/controls-dom.ts";
import { initListing } from "../src/scripts/listing-dom.ts";
import type { StorageLike } from "../src/scripts/prefs.ts";

/** Fixes from the round 18 pre-gate review: first interactions while the listing island loads. */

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
  <section data-controls="listing" hidden>
    <select data-sort-select><option value="weight-asc">Lightest</option></select>
    <fieldset>
      <button type="button" data-filter-class="frameless" aria-pressed="false">Frameless</button>
      <button type="button" data-filter-class="framed" aria-pressed="false">Framed</button>
    </fieldset>
    <p data-listing-status></p>
  </section>
  <ul data-list="builds">
    <li data-model="a" data-weight-g="500" data-capacity-l="20" data-class="frameless">A</li>
    <li data-model="b" data-weight-g="700" data-capacity-l="30" data-class="framed">B</li>
  </ul>
  <section class="table-scroll" tabindex="0">
    <table data-sortable><thead><tr><th data-sort-key="weight">Weight</th></tr></thead>
    <tbody><tr><td data-sort-value="700">700 g</td></tr><tr><td data-sort-value="500">500 g</td></tr></tbody></table>
  </section>
</body></html>`;

const makeDoc = () => new DOMParser().parseFromString(LISTING_HTML, "text/html");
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

describe("a build-class chip clicked as the first interaction, before the island loads", () => {
  it("toggles the chip and filters the listing on that first click", async () => {
    const doc = makeDoc();
    const pending = deferred<{ initListing: typeof initListing }>();
    initListingControls(doc, {
      storage: memoryStorage(),
      session: memoryStorage(),
      loadListing: () => pending.promise,
    });
    const chip = doc.querySelector<HTMLElement>('[data-filter-class="framed"]') as HTMLElement;
    chip.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    chip.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    pending.resolve({ initListing });
    await flush();
    expect(chip.getAttribute("aria-pressed")).toBe("true");
    expect(doc.querySelector<HTMLElement>('[data-model="a"]')?.hidden).toBe(true);
    expect(doc.querySelector<HTMLElement>('[data-model="b"]')?.hidden).toBe(false);
    // The replay toggles once: a second click after mount clears it again.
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
    const chip = (name: string) => doc.querySelector(`[data-filter-class="${name}"]`) as HTMLElement;
    const shown = () => [...doc.querySelectorAll<HTMLElement>("[data-model]")].filter((li) => !li.hidden).length;
    const mount = async () => {
      pending.resolve({ initListing });
      await flush();
    };
    return { doc, click, chip, shown, mount };
  };

  it("keeps both chips selected when two different chips are clicked before it mounts", async () => {
    const { click, chip, shown, mount } = start();
    click(chip("framed"));
    click(chip("frameless"));
    // Each click shows at once, before the island arrives.
    expect(chip("framed").getAttribute("aria-pressed")).toBe("true");
    expect(chip("frameless").getAttribute("aria-pressed")).toBe("true");
    await mount();
    expect(chip("framed").getAttribute("aria-pressed")).toBe("true");
    expect(chip("frameless").getAttribute("aria-pressed")).toBe("true");
    expect(shown()).toBe(2);
    // Mounting did not toggle either again: one click now clears just that chip.
    chip("framed").click();
    expect(chip("framed").getAttribute("aria-pressed")).toBe("false");
    expect(chip("frameless").getAttribute("aria-pressed")).toBe("true");
    expect(shown()).toBe(1);
  });

  it("leaves a chip clicked twice before it mounts unselected", async () => {
    const { click, chip, shown, mount } = start();
    click(chip("framed"));
    click(chip("framed"));
    expect(chip("framed").getAttribute("aria-pressed")).toBe("false");
    await mount();
    expect(chip("framed").getAttribute("aria-pressed")).toBe("false");
    expect(chip("frameless").getAttribute("aria-pressed")).toBe("false");
    expect(shown()).toBe(2);
  });

  it("keeps a chip and then a header clicked before it mounts: the filter and the sort", async () => {
    const { doc, click, chip, mount } = start();
    click(chip("framed"));
    const th = doc.querySelector("th[data-sort-key]") as HTMLElement;
    click(th);
    await mount();
    expect(chip("framed").getAttribute("aria-pressed")).toBe("true");
    expect(doc.querySelector<HTMLElement>('[data-model="a"]')?.hidden).toBe(true);
    expect(doc.querySelector<HTMLElement>('[data-model="b"]')?.hidden).toBe(false);
    expect(th.getAttribute("aria-sort")).toBe("ascending");
    expect(weights(doc)).toEqual(["500", "700"]);
  });

  it("keeps a header and then a chip clicked before it mounts: the sort and the filter", async () => {
    const { doc, click, chip, mount } = start();
    const th = doc.querySelector("th[data-sort-key]") as HTMLElement;
    click(th);
    click(chip("framed"));
    await mount();
    expect(chip("framed").getAttribute("aria-pressed")).toBe("true");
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
