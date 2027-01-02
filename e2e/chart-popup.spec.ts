import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { shownFabrics } from "../apps/web/src/format.ts";
import { formatPrice } from "../apps/web/src/listing-view.ts";
import { APPROVED_TYPE_PATHS } from "../packages/deploy/test/approved-lists.ts";
import { hasVolume, listedBags } from "./charted-bags.ts";
import { placed, still } from "./placed.ts";
import { gotoReady, watch } from "./ready.ts";

const LISTS = ["/backpacks", "/backpacks/uhmwpe", ...APPROVED_TYPE_PATHS];
const POPUP_FILES = /\/assets\/(?:popup|chart-details)-/;

async function openChart(page: Page, path = "/backpacks") {
  await gotoReady(page, `${path}#map`);
  // A numbered list puts itself back at `#map` as it starts, unless a wheel or a finger has moved it: a test's own
  // scroll before that is undone, and its tap lands beside the chart.
  await expect(page.locator("[data-facets]:not([data-ready])")).toHaveCount(0);
  const plot = page.locator("#vplot");
  await plot.scrollIntoViewIfNeeded();
  const svg = plot.locator("svg.chart");
  await plot.locator("[data-point]").first().waitFor();
  await expect(svg).toHaveAttribute("aria-busy", "false");
  const pick = plot.locator("select");
  const id = async (name: string) =>
    (await pick.locator("option").getByText(name, { exact: true }).getAttribute("value")) ?? "";
  return { plot, svg, pick, id, popup: plot.locator(".pop"), line: plot.locator("output") };
}
type Chart = Awaited<ReturnType<typeof openChart>>;

/** The middle of a bag's largest mark, once that mark stands in the middle of the window, or at `part` of its height. */
const mark = async ({ plot, id }: Chart, name: string, part?: number) =>
  placed(plot.locator(`[data-point="${await id(name)}"] .build-dot`).last(), part);
/** Puts the mouse on a bag as a hand does: from beside it, then onto it. */
async function hover(page: Page, at: readonly [number, number]) {
  await page.mouse.move(at[0] + 3, at[1] + 3);
  await page.mouse.move(...at);
}
/** Two boxes of one moment. Read one after the other, a page that still scrolls puts them apart. */
const together = async (a: Locator, b: Locator) => {
  const [first, second] = await a.evaluate(
    (a, b) => [a, b as Element].map((el) => el.getBoundingClientRect().toJSON()) as [DOMRect, DOMRect],
    await b.elementHandle(),
  );
  // A hidden element has an empty box at 0, 0.
  if (!first.width || !second.width) throw Error("no dot or no popup");
  return [first, second] as const;
};
const focused = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    return el === document.body ? "the page" : el?.ariaLabel || el?.textContent?.slice(0, 20);
  });
const MAX = "Able Carry Max Backpack 32L";
/** A wide stand-in for the device's own font, the same on a Mac and on Linux. */
const WIDE = 'Verdana, "DejaVu Sans", sans-serif';

test("a dot under another bag's bar shows the dot's own bag", { tag: "@once" }, async ({ page }) => {
  const chart = await openChart(page);
  const [x, y] = await mark(chart, MAX);
  // The Forge 30's bar passes over this dot, and the mouse comes along it.
  await page.mouse.move(x - 40, y);
  await expect(chart.line).toContainText("Forge 30");
  await page.mouse.move(x, y, { steps: 8 });
  await expect(chart.line).toContainText(MAX);
  await expect(chart.popup).toHaveAccessibleName(MAX);
});

test("a click or a tap on the open bag's shading keeps its popup", { tag: "@light" }, async ({ page }, { project }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { plot, pick, popup } = await openChart(page);
  await pick.selectOption({ label: MAX });
  await expect(popup).toBeVisible();
  const [x, y] = await placed(plot.locator(".range"));
  const hit = () => page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.getAttribute("class"), [x, y] as const);
  expect(await hit()).toBe("range");
  await (project.name.startsWith("phone") ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
  await expect(pick.locator("option:checked")).toHaveText(MAX);
  await expect(popup).toBeVisible();
});

test("a click on the chart draws no frame round it, and the keyboard's focus stays visible", {
  tag: "@once",
}, async ({ page }) => {
  const chart = await openChart(page);
  const outline = () => chart.svg.evaluate((el) => getComputedStyle(el).outlineStyle);
  await page.mouse.click(...(await mark(chart, MAX)));
  await expect(chart.pick).not.toHaveValue("-1");
  await expect(chart.svg).toBeFocused();
  expect(await outline()).toBe("none");
  // The same chart reached by a key, as by a script that moves the keyboard to it.
  await page.keyboard.press("Tab");
  await chart.svg.focus();
  expect(await outline()).not.toBe("none");
});

test("nothing of the popup loads before the chart is used, and it loads once", { tag: "@once" }, async ({ page }) => {
  const loaded: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (POPUP_FILES.test(pathname)) loaded.push(pathname);
  });
  const chart = await openChart(page);
  await page.mouse.move(2, 2);
  await page.waitForLoadState("networkidle");
  expect(loaded).toEqual([]);

  const at = await mark(chart, MAX);
  await hover(page, at);
  await expect(chart.popup).toBeVisible();
  await page.mouse.move(2, 2);
  await expect(chart.popup).toBeHidden();
  await hover(page, at);
  await expect(chart.popup).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(loaded.toSorted((a, b) => (a < b ? -1 : 1))).toEqual([
    await chart.plot.getAttribute("data-details"),
    expect.stringMatching(/^\/assets\/popup-[\w-]{8}\.js$/),
  ]);
  const picture = chart.popup.locator("img");
  await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
});

test("the mouse can move from a dot into its popup, and leaving both closes it", { tag: "@once" }, async ({ page }) => {
  await page.clock.install();
  const chart = await openChart(page);
  const { popup } = chart;
  const [x, y] = await mark(chart, MAX);
  await hover(page, [x, y]);
  await expect(popup).toBeVisible();
  await expect(popup.getByRole("button", { name: "Close" })).toBeHidden();
  const box = await popup.boundingBox();
  if (!box) throw Error("no popup");
  // In a straight line, over whatever bags lie on it, and then a while inside.
  await page.clock.pauseAt(Date.now() + 1000);
  const steps = 8;
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(x + ((box.x + 40 - x) * i) / steps, y + ((box.y + 60 - y) * i) / steps);
    await page.clock.runFor(25);
  }
  await page.clock.runFor(1000);
  await expect(popup).toHaveAccessibleName(MAX);
  await page.clock.resume();
  await page.mouse.move(2, 2);
  await expect(popup).toBeHidden();
  await expect(chart.svg.locator(".hot")).toHaveCount(0);
});

test("a click keeps the popup until Escape, its × or a click elsewhere", { tag: "@once" }, async ({ page }) => {
  const chart = await openChart(page);
  const { popup, pick } = chart;
  const other = await mark(chart, "Aer Day Pack 3");
  const ways: Record<string, () => Promise<unknown>> = {
    Escape: () => page.keyboard.press("Escape"),
    "×": () => popup.getByRole("button", { name: "Close" }).click(),
    "a click on the page": () => page.locator("#map h2").first().click(),
  };
  for (const [way, close] of Object.entries(ways))
    await test.step(way, async () => {
      await page.mouse.click(...(await mark(chart, MAX)));
      // Another bag under the mouse no longer changes it.
      await hover(page, other);
      await page.waitForTimeout(400);
      await expect(popup).toHaveAccessibleName(MAX);
      await expect(popup.getByRole("button", { name: "Close" })).toBeVisible();
      await close();
      await expect(popup).toBeHidden();
      await expect(pick).toHaveValue("-1");
    });
});

test("the picker opens the popup and keeps the keyboard, and Escape inside gives it back", { tag: "@once" }, async ({
  page,
}) => {
  const errors = await watch(page);
  const { popup, pick } = await openChart(page);
  await pick.focus();
  await page.keyboard.press("ArrowDown");
  const first = await pick.locator("option").nth(1).textContent();
  const second = await pick.locator("option").nth(2).textContent();
  await expect(popup).toHaveAccessibleName(first ?? "");
  await expect(pick).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(popup).toHaveAccessibleName(second ?? "");
  for (const name of ["Close", "See the bag", "Add to compare"]) {
    await page.keyboard.press("Tab");
    expect(await focused(page)).toBe(name);
    expect(await page.evaluate(() => getComputedStyle(document.activeElement as Element).outlineStyle)).toBe("solid");
  }
  await page.keyboard.press("Escape");
  await expect(popup).toBeHidden();
  await expect(pick).toBeFocused();

  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(popup).toBeHidden();
  await expect(pick).toBeFocused();
  expect(errors).toEqual([]);
});

test("a bag picked from the list below the window has its popup beside it once the page scrolls there", {
  tag: "@once",
}, async ({ page }) => {
  const { plot, popup, pick } = await openChart(page, "/pouches");
  await pick.selectOption({ label: "Aer Slim Pouch 2" });
  await expect(popup).toBeInViewport({ ratio: 1 });
  const dot = plot.locator(`[data-point="${await pick.inputValue()}"] .build-dot`).last();
  await expect(dot).not.toBeInViewport();
  await page.mouse.move(5, 300);
  // A turn of the wheel at a time, as a hand scrolls, until the dot is in the middle of the window.
  await expect(async () => {
    await page.mouse.wheel(0, 100);
    expect((await dot.boundingBox())?.y).toBeLessThan(450);
  }).toPass({ intervals: [100] });
  await still(dot);
  const [at, card] = await together(dot, popup);
  expect(card.y).toBeLessThanOrEqual(at.y);
  expect(card.y + card.height).toBeGreaterThanOrEqual(at.y + at.height);
});

test("a bag picked from the list has its popup beside it when its dot first shows at the window's edge", {
  tag: "@once",
}, async ({ page }) => {
  const { plot, popup, pick } = await openChart(page, "/pouches");
  await pick.selectOption({ label: "Aer Slim Pouch 2" });
  await expect(popup).toBeInViewport({ ratio: 1 });
  const dot = plot.locator(`[data-point="${await pick.inputValue()}"] .build-dot`).last();
  await expect(dot).not.toBeInViewport();
  // The page stops with the dot whole, 2 px above the window's foot, and then goes on.
  for (const by of ["edge", 300] as const) {
    await dot.evaluate((el, by) => {
      const { bottom } = el.getBoundingClientRect();
      scrollBy({ top: by === "edge" ? bottom - innerHeight + 2 : by, behavior: "instant" });
    }, by);
    await still(dot);
  }
  const [at, card] = await together(dot, popup);
  expect(card.y).toBeLessThanOrEqual(at.y);
  expect(card.y + card.height).toBeGreaterThanOrEqual(at.y + at.height);
});

test("a bag picked from the list low in the window has its popup whole, clear of the list and the buttons", {
  tag: "@once",
}, async ({ page }) => {
  const { plot, popup, pick } = await openChart(page);
  await pick.evaluate((el) => {
    el.scrollIntoView({ block: "end", behavior: "instant" });
    scrollBy({ top: 60, behavior: "instant" });
  });
  await pick.selectOption({ label: "Ctactical CT21 Plus" });
  await expect(popup).toBeInViewport({ ratio: 1 });
  const [card, list, bar] = await Promise.all([popup, pick, plot.locator(".plot-zoom")].map((el) => el.boundingBox()));
  if (!card || !list || !bar) throw Error("no popup, list or buttons");
  expect(card.height).toBeGreaterThan(300);
  expect(card.y + card.height <= list.y || card.y >= bar.y + bar.height).toBe(true);
  await expect(pick).toBeInViewport({ ratio: 1 });
});

test("the popup compares its bag, and says so when five are compared already", { tag: "@light" }, async ({ page }) => {
  const { plot, popup, pick } = await openChart(page);
  const add = popup.getByRole("button", { name: "Add to compare" });
  for (const [i, index] of [3, 10, 17, 24, 31].entries()) {
    await pick.selectOption({ index });
    await add.click();
    await expect(plot.getByRole("button", { name: /^Remove / })).toHaveCount(i + 1);
    await expect(popup).toBeHidden();
  }
  await pick.selectOption({ index: 5 });
  await add.press("Enter");
  await expect(popup.getByText("Remove a bag to compare another.")).toBeVisible();
  await expect(plot.getByRole("button", { name: /^Remove / })).toHaveCount(5);
  await pick.selectOption({ index: 3 });
  await expect(popup.getByText("Remove a bag to compare another.")).toHaveCount(0);
  await popup.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(plot.getByRole("button", { name: /^Remove / })).toHaveCount(4);
});

/** The popup's version rows, each cell's text. */
const rows = (popup: Locator) =>
  popup.locator("tr:has(th[scope=row])").evaluateAll((all) =>
    all.map((row) => {
      const [label, ...cells] = [...row.children];
      const small = label?.querySelector("small")?.textContent ?? "";
      return {
        name: label?.textContent?.slice(0, -small.length || undefined) ?? "",
        small,
        cells: cells.map((c) => c.textContent),
      };
    }),
  );

for (const path of [...LISTS, "/backpacks/nylon", "/backpacks/x-pac"])
  test(`the popup gives every bag on ${path} the facts the catalogue has, and its card's drawing`, {
    tag: "@once",
  }, async ({ page }) => {
    const chart = await openChart(page, path);
    const { popup, pick } = chart;
    const sorted = (list: string[]) => list.toSorted((a, b) => (a < b ? -1 : 1));
    let priceless = 0;
    for (const bag of listedBags(path).filter(hasVolume)) {
      const name = `${bag.brand} ${bag.name}`;
      await pick.selectOption({ label: name });
      await expect(popup).toHaveAccessibleName(name);
      const sized = bag.builds.filter((b) => b.capacityLitres !== null);
      const shown = await rows(popup);
      const flat = (text: string) => text.replace(/\s/g, "");
      expect(shown, name).toHaveLength(sized.length);
      expect(sorted(shown.map(({ cells }) => flat(`${cells[0]} ${cells.at(-1)}`)))).toEqual(
        sorted(sized.map((b) => flat(`${b.weightGrams}g${b.listPrice ? formatPrice(b.listPrice) : ""}`))),
      );
      // Each version's weight, price and fabrics are in one row.
      for (const b of sized)
        expect(
          shown.some(
            (row) =>
              flat(`${row.cells[0]}`) === `${b.weightGrams}g` &&
              flat(`${row.cells.at(-1)}`) === flat(b.listPrice ? formatPrice(b.listPrice) : "") &&
              shownFabrics(b).every((fabric) => `${row.name} ${row.small}`.includes(fabric)),
          ),
          `${name}: ${b.slug}`,
        ).toBe(true);
      priceless += sized.filter((b) => !b.listPrice).length;
      const card = page.locator(`[data-model="${bag.slug}"] img[src*="-sketch-front.svg"]`).first();
      if (await card.count())
        expect(await popup.locator("img").getAttribute("src")).toBe(await card.getAttribute("src"));
    }
    if (path === "/backpacks") expect(priceless).toBeGreaterThan(0);
  });

test("the weights and densities follow the units, and a version picked by its dot is marked", {
  tag: "@once",
}, async ({ page }) => {
  const chart = await openChart(page);
  const { popup, plot, id } = chart;
  await page.mouse.click(...(await mark(chart, MAX)));
  await expect(popup.locator("th[scope=col]")).toHaveText([/^30\sL$/, /^32\sL$/]);
  const grams = await rows(popup);
  expect(grams[0]?.cells[0]).toMatch(/^1\s800\sg$/);
  expect(grams[0]?.cells.slice(1, 3).map((c) => c?.replace(/\s/g, ""))).toEqual(["60.0g/L", "56.3g/L"]);
  await expect(popup.locator(".at th")).toContainText("Ripstop");

  // The units button is no click elsewhere: the popup stays, in pounds.
  await page.locator('[data-units-set="imperial"]').click();
  await expect(popup.locator("td", { hasText: /lb$/ }).first()).toBeVisible();
  const pounds = await rows(popup);
  expect(pounds[0]?.cells.slice(1, 3).map((c) => c?.replace(/\s/g, ""))).toEqual(["7.6L/lb", "8.1L/lb"]);

  await mark(chart, MAX);
  const second = await plot.locator(`[data-point="${await id(MAX)}"] .build-dot[fill="#b7490b"]`).boundingBox();
  if (!second) throw Error("no second version");
  await page.mouse.click(second.x + second.width / 2, second.y + second.height / 2);
  await expect(popup.locator(".at th")).toContainText("X-Pac");
});

test("moving the mouse from one version's dot to another marks the other's row, and the popup stays put", {
  tag: "@once",
}, async ({ page }) => {
  const chart = await openChart(page);
  const { popup, plot, id } = chart;
  await hover(page, await mark(chart, MAX));
  await expect(popup.locator(".at th")).toContainText("Ripstop");
  const card = await popup.boundingBox();
  const second = await plot.locator(`[data-point="${await id(MAX)}"] .build-dot[fill="#b7490b"]`).boundingBox();
  if (!second) throw Error("no second version");
  await page.mouse.move(second.x + second.width / 2, second.y + second.height / 2);
  await expect(popup.locator(".at th")).toContainText("X-Pac");
  expect(await popup.boundingBox()).toEqual(card);
});

test(
  "a bag zoomed until only the middle of its bar shows has its popup by that bar",
  { tag: "@light" },
  async ({ page }, { project }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    const { plot, svg, popup, id } = await openChart(page, "/slings");
    const bag = plot.locator(`[data-point="${await id("CODEOFBELL X-PAK EVO")}"]`);
    const bar = bag.locator(".range-bar");
    // A break can cut the bar in two: zoom into the part before it.
    const [x, y] = await placed(bar.first());
    await page.mouse.move(x, y);
    await page.keyboard.down("Control");
    await expect(async () => {
      if (await bag.locator(".build-dot").count()) await page.mouse.wheel(0, -100);
      await expect(bag.locator(".build-dot")).toHaveCount(0, { timeout: 200 });
    }).toPass();
    await page.keyboard.up("Control");
    await expect(svg).toHaveAttribute("aria-busy", "false");
    await expect(bar).toHaveCount(1);
    await page.mouse.move(5, 5);
    await expect(popup).toBeHidden();

    const phone = project.name.startsWith("phone");
    // Low on a phone's screen, where the panel would cover it.
    const [, low] = await placed(bar, phone ? 0.83 : 0.5);
    await (phone ? page.touchscreen.tap(x, low) : page.mouse.click(x, low));
    await expect(popup).toHaveAccessibleName("CODEOFBELL X-PAK EVO");
    const [at, card] = [await bar.boundingBox(), await popup.boundingBox()];
    if (!at || !card) throw Error("no bar or no popup");
    if (phone) expect(card.y - (at.y + at.height)).toBeGreaterThan(10);
    else {
      expect(card.x).toBeLessThan(x);
      expect(card.x + card.width).toBeGreaterThan(x);
      const gap = Math.max(card.y - (at.y + at.height), at.y - (card.y + card.height));
      expect(gap).toBeGreaterThan(0);
      expect(gap).toBeLessThan(30);
    }
  },
);

test("the area between a bag's weights and volumes is shaded while the bag is picked or compared", {
  tag: "@once",
}, async ({ page }) => {
  const { plot, svg, pick, id } = await openChart(page);
  const max = await id(MAX);
  const shaded = svg.locator(".range");
  await pick.selectOption(max);
  await expect(shaded).toHaveCount(1);
  const [area, first, second, last] = await plot
    .locator(`[data-point="${max}"] :is(.range, .build-dot)`)
    .evaluateAll((all) =>
      all.map((el) => {
        const { x, y, width, height } = (el as SVGGraphicsElement).getBBox();
        return el.matches(".range") ? [x, y, x + width, y + height] : [x + width / 2, y + height / 2];
      }),
    );
  const dots = [first, second, last] as number[][];
  const ends = (i: number) => [Math.min(...dots.map((d) => d[i] ?? 0)), Math.max(...dots.map((d) => d[i] ?? 0))];
  const [[left, right], [top, bottom]] = [ends(0), ends(1)] as [number[], number[]];
  for (const [i, edge] of [left, top, right, bottom].entries()) expect(area?.[i]).toBeCloseTo(edge ?? 0, 1);

  await plot.locator(".plot-zoom").getByRole("button", { name: "Add to compare" }).click();
  await expect(shaded).toHaveCount(1);
  // One weight, so its level bar is the whole range.
  await pick.selectOption(await id("Black Ember Forge 30"));
  await expect(shaded).toHaveCount(1);
  await plot.getByRole("button", { name: /^Remove / }).click();
  await expect(shaded).toHaveCount(0);
});

for (const width of [1280, 1024])
  test(`the popup stays in the window at ${width} px and covers none of its own bag's marks`, {
    tag: "@once",
  }, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const { plot, pick, popup } = await openChart(page);
    const ids = await pick
      .locator("option")
      .evaluateAll((all) => all.slice(1).map((o) => (o as HTMLOptionElement).value));
    await pick.focus();
    await expect(plot).toHaveClass(/ready/);
    const sides = new Set<string>();
    for (const id of ids) {
      await plot
        .locator(`[data-point="${id}"] .build-dot`)
        .last()
        .evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
      await pick.evaluate((select: HTMLSelectElement, id) => {
        select.value = id;
        select.dispatchEvent(new Event("change"));
      }, id);
      const { box, marks, view } = await plot.evaluate((el, id) => {
        const rect = (n: Element) => n.getBoundingClientRect().toJSON() as DOMRect;
        return {
          box: rect(el.querySelector(".pop") as Element),
          marks: [...el.querySelectorAll(`[data-point="${id}"] :is(.build-dot, .range-bar)`)].map(rect),
          view: [innerWidth, innerHeight] as const,
        };
      }, id);
      const covered = marks.filter(
        (m) => m.right > box.left && m.left < box.right && m.bottom > box.top && m.top < box.bottom,
      );
      expect(covered, id).toEqual([]);
      expect(Math.min(box.left, box.top), id).toBeGreaterThanOrEqual(0);
      expect(box.right, id).toBeLessThanOrEqual(view[0]);
      expect(box.bottom, id).toBeLessThanOrEqual(view[1]);
      const last = marks.at(-1);
      if (last) sides.add(box.left > last.right ? "right" : box.right < last.left ? "left" : "above or below");
    }
    await expect(popup).toBeVisible();
    expect(sides).toContain("right");
    expect(sides).toContain("left");
  });

for (const file of ["popup", "chart-details"])
  test(`without the ${file} file the line gives the bag's facts, and the next use asks again`, {
    tag: "@light",
  }, async ({ page }) => {
    let refused = 0;
    await page.route(`**/assets/${file}-*`, (route) => (refused++ ? route.continue() : route.abort()));
    const { plot, pick, popup, line } = await openChart(page);
    await pick.selectOption({ index: 4 });
    const name = (await pick.locator("option").nth(4).textContent()) ?? "";
    await expect.poll(() => refused).toBe(1);
    await expect(popup).toHaveCount(0);
    await expect(line).toHaveText(new RegExp(`^${name}.* L · .*\\d\\sg`));
    // At the foot of the window, and whole.
    const box = await line.boundingBox();
    expect(box?.height).toBeGreaterThan(20);
    expect(Math.round((box?.y ?? 0) + (box?.height ?? 0))).toBe(page.viewportSize()?.height);
    expect(await line.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);

    await pick.selectOption({ index: 5 });
    await expect(popup).toBeVisible();
    await expect(plot).toHaveClass(/ready/);
    // The line stays for screen readers only.
    expect((await line.boundingBox())?.height).toBe(1);
  });

test("the line shows a bag until a slow popup is ready, which then opens on that bag", { tag: "@light" }, async ({
  page,
}) => {
  const gate = Promise.withResolvers<void>();
  await page.route("**/assets/popup-*", async (route) => {
    await gate.promise;
    await route.continue();
  });
  const { plot, svg, pick, popup, line } = await openChart(page);
  await pick.selectOption({ index: 4 });
  const name = (await pick.locator("option").nth(4).textContent()) ?? "";
  expect((await line.boundingBox())?.height).toBeGreaterThan(20);
  await expect(line).toContainText(name);
  // A control elsewhere on the page is no tap elsewhere.
  await page.locator('[data-units-set="imperial"]').click();
  await expect(line).toHaveText(new RegExp(`^${name}.*\\d\\slb`));
  await expect(line).toHaveClass(/pinned/);
  const { y } = await still(svg);
  gate.resolve();
  // The popup's code has run, and the reader is still where they were: on a phone, up at the units.
  await expect(plot).toHaveClass(/ready/);
  expect((await still(svg)).y).toBe(y);
  await svg.scrollIntoViewIfNeeded();
  await expect(popup).toHaveAccessibleName(name);
  await expect(popup).toBeVisible();
});

const DISMISS: Record<string, (page: Page) => Promise<void>> = {
  Escape: (page) => page.keyboard.press("Escape"),
  "a tap elsewhere": (page) => page.locator("#map h2").first().click(),
};
for (const [way, dismiss] of Object.entries(DISMISS)) {
  test(`${way} closes the line while the popup loads, and the popup then stays closed`, { tag: "@light" }, async ({
    page,
  }) => {
    const gate = Promise.withResolvers<void>();
    await page.route("**/assets/popup-*", async (route) => {
      await gate.promise;
      await route.continue();
    });
    const { plot, pick, popup, line } = await openChart(page);
    await pick.selectOption({ index: 4 });
    await expect(line).toHaveClass(/pinned/);
    await dismiss(page);
    await expect(line).not.toHaveClass(/pinned/);
    await expect(pick).toHaveValue("-1");
    gate.resolve();
    await expect(plot).toHaveClass(/ready/);
    await expect(popup).toBeHidden();
  });

  test(`${way} closes the line when the popup did not load`, { tag: "@light" }, async ({ page }) => {
    await page.route("**/assets/popup-*", (route) => route.abort());
    const { pick, line } = await openChart(page);
    const failed = page.waitForEvent("requestfailed", (r) => r.url().includes("/assets/popup-"));
    await pick.selectOption({ index: 4 });
    await failed;
    expect((await line.boundingBox())?.height).toBeGreaterThan(20);
    await dismiss(page);
    await expect.poll(async () => (await line.boundingBox())?.height).toBe(1);
    await expect(pick).toHaveValue("-1");
  });
}

type Place = [x: number, y: number];
async function fingers(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  return (type: "touchStart" | "touchMove" | "touchEnd", ...points: Place[]) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
}

test("on a phone a tap opens the panel clear of the bag, and a swipe down, × or a tap elsewhere closes it", {
  tag: "@phone-light",
}, async ({ page }) => {
  const chart = await openChart(page);
  const { plot, popup, pick, svg, id } = chart;
  const dot = plot.locator(`[data-point="${await id(MAX)}"] .build-dot`).last();
  const open = async () => {
    // Low on the screen, where the panel would cover it.
    await page.touchscreen.tap(...(await mark(chart, MAX, 0.93)));
    await expect(popup).toHaveAccessibleName(MAX);
    // The page moves up just enough.
    await expect
      .poll(async () => {
        const [mark, panel] = [await dot.boundingBox(), await popup.boundingBox()];
        return (panel?.y ?? 0) - ((mark?.y ?? 0) + (mark?.height ?? 0));
      })
      .toBeGreaterThan(20);
    await still(dot);
  };
  const touch = await fingers(page);
  const swipe = async (by: number) => {
    const box = await still(popup);
    const [x, y] = [box.x + box.width / 2, box.y + 30];
    await touch("touchStart", [x, y]);
    for (let i = 1; i <= 6; i++) await touch("touchMove", [x, y + (by * i) / 6]);
    await touch("touchEnd");
  };

  await open();
  const size = await still(popup);
  expect(Math.round(size.y + size.height)).toBe(page.viewportSize()?.height);
  await swipe(30);
  await expect.poll(async () => (await popup.boundingBox())?.y).toBe(size.y);
  await swipe(110);
  await expect(popup).toBeHidden();
  await expect(pick).toHaveValue("-1");

  await open();
  const close = popup.getByRole("button", { name: "Close" });
  const target = await close.boundingBox();
  expect(Math.min(target?.width ?? 0, target?.height ?? 0)).toBeGreaterThanOrEqual(44);
  await close.tap();
  await expect(popup).toBeHidden();

  await open();
  await svg.evaluate((el) => el.scrollIntoView({ block: "start", behavior: "instant" }));
  await page.locator("#vplot .plot-controls b").tap();
  await expect(popup).toBeHidden();
});

/** What a reader can be doing on a phone's page, or a small window's, when the first popup arrives. */
const BUSY = {
  "a finger on Add to compare": async (page: Page, at: Place) => {
    const touch = await fingers(page);
    await touch("touchStart", at);
    return () => touch("touchEnd");
  },
  "the mouse on Add to compare": async (page: Page, at: Place) => {
    await page.mouse.move(...at);
    await page.mouse.down();
    return () => page.mouse.up();
  },
  "a finger scrolling": async (page: Page, [x]: Place) => {
    const touch = await fingers(page);
    await touch("touchStart", [x, 500]);
    for (let i = 1; i <= 6; i++) await touch("touchMove", [x, 500 - 10 * i]);
    return () => touch("touchEnd");
  },
  "the wheel": async (page: Page) => {
    await page.mouse.wheel(0, 40);
    return async () => {};
  },
};
/** Picks a bag low on the screen, where the panel covers it. The popup's file waits until `arrive` is called. */
async function pickEarly(page: Page) {
  const chart = await openChart(page);
  const gate = Promise.withResolvers<void>();
  await page.route(/\/assets\/popup-/, async (route) => {
    await gate.promise;
    await route.continue();
  });
  await page.touchscreen.tap(...(await mark(chart, MAX, 0.93)));
  await expect(chart.pick.locator("option:checked")).toHaveText(MAX);
  const arrive = async () => {
    gate.resolve();
    await expect(chart.popup).toBeVisible();
  };
  return { ...chart, arrive, dot: chart.plot.locator(".hot .build-dot").last() };
}
for (const [act, begin] of Object.entries(BUSY))
  test(`the first popup leaves the page alone when it arrives under ${act}`, {
    tag: "@phone-light",
  }, async ({ page }) => {
    const { plot, svg, popup, dot, arrive } = await pickEarly(page);
    const compare = plot.locator(".plot-zoom").getByRole("button", { name: "Add to compare" });
    const button = await still(compare);
    const from = await page.evaluate(() => scrollY);
    const end = await begin(page, [button.x + button.width / 2, button.y + button.height / 2]);
    const onButton = act.endsWith("compare");
    if (!onButton) await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(from);
    const { y } = await still(svg);
    await arrive();
    expect((await still(svg)).y).toBe(y);
    // The page had a reason to move: the panel covers the bag.
    expect((await still(dot)).y).toBeGreaterThan((await still(popup)).y);
    await end();
    await expect(plot.getByRole("button", { name: `Remove ${MAX}` })).toHaveCount(onButton ? 1 : 0);
  });

test("the first popup leaves the page alone when it arrives after Page Up", {
  tag: "@phone-light",
}, async ({ page }) => {
  const gate = Promise.withResolvers<void>();
  await page.route(/\/assets\/popup-/, async (route) => {
    await gate.promise;
    await route.continue();
  });
  const { svg, pick, popup } = await openChart(page);
  await pick.focus();
  await page.keyboard.press("ArrowDown");
  await expect(pick).not.toHaveValue("-1");
  // Page Up scrolls nothing while the picker has the focus.
  await page.keyboard.press("Tab");
  await still(svg);
  const from = await page.evaluate(() => scrollY);
  await page.keyboard.press("PageUp");
  await expect.poll(() => page.evaluate(() => scrollY)).toBeLessThan(from - 100);
  const { y } = await still(svg);
  gate.resolve();
  // Shown, though with the chart off the screen the panel stays out of the way.
  await expect(popup).not.toHaveAttribute("hidden");
  expect((await still(svg)).y).toBe(y);
});

test("the first popup clears its bag when only the page has moved since the pick", {
  tag: "@phone-light",
}, async ({ page }) => {
  const { svg, popup, dot, arrive } = await pickEarly(page);
  const from = await page.evaluate(() => scrollY);
  const { y } = await still(svg);
  // Something above the chart grows, and the browser scrolls to keep the chart in its place.
  await page.locator("#packs").evaluate((el) => {
    const more = document.createElement("div");
    more.style.height = "300px";
    el.before(more);
  });
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(from + 200);
  expect((await still(svg)).y).toBeCloseTo(y, 0);
  await arrive();
  const mark = await still(dot);
  expect(mark.y + mark.height).toBeLessThan((await still(popup)).y);
});

test("with the panel open one finger still scrolls the page and two still pinch it", {
  tag: "@phone-light",
}, async ({ page }) => {
  const { svg, popup, pick } = await openChart(page);
  await pick.selectOption({ index: 4 });
  await expect(popup).toBeVisible();
  const box = await still(popup);
  const touch = await fingers(page);
  const x = box.x + box.width / 2;
  const above = Math.max((await still(svg)).y, 0) + 200;
  const from = await page.evaluate(() => scrollY);
  await touch("touchStart", [x, above]);
  for (let i = 1; i <= 8; i++) await touch("touchMove", [x, above - 15 * i]);
  await touch("touchEnd");
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(from + 60);
  await expect(popup).toBeVisible();

  const scale = () => page.evaluate(() => visualViewport?.scale ?? 0);
  expect(await scale()).toBe(1);
  const y = box.y + 40;
  await touch("touchStart", [x - 20, y]);
  await touch("touchStart", [x - 20, y], [x + 20, y]);
  for (let i = 1; i <= 8; i++) await touch("touchMove", [x - 20 - 10 * i, y], [x + 20 + 10 * i, y]);
  await touch("touchEnd");
  await expect.poll(scale).toBeGreaterThan(1.5);
  await expect(popup).toBeVisible();
});

for (const [width, text] of [
  [320, 16],
  [320, 32],
  [390, 32],
  [1280, 32],
] as const)
  test(`the popup fits a ${width} px window with ${text} px text on every list`, { tag: "@once" }, async ({ page }) => {
    // The device's own font stands in when Archivo is late, and can be wider.
    await page.route("**/*.woff2", (route) => route.abort());
    await page.setViewportSize({ width, height: 800 });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Page.setFontSizes", { fontSizes: { standard: text } });
    for (const path of LISTS) {
      const { plot, popup, pick } = await openChart(page, path);
      await plot.evaluate((el, font) => {
        el.style.fontFamily = font;
      }, WIDE);
      const longest = await pick
        .locator("option")
        .evaluateAll(
          (all) =>
            (all.slice(1) as HTMLOptionElement[]).reduce((a, b) => (b.text.length > a.text.length ? b : a)).value,
        );
      for (const choice of [longest, "0"]) {
        await pick.selectOption(choice);
        await expect(popup).toBeVisible();
        await still(popup);
        await expect(popup.getByText("1 versions")).toHaveCount(0);
        const found = await plot.evaluate((el) => {
          const pop = el.querySelector(".pop") as HTMLElement;
          const { left, right, top, bottom } = pop.getBoundingClientRect();
          const cut = [pop, ...pop.querySelectorAll<HTMLElement>(".top, .top *, .do, .do *")]
            .filter((n) => n.scrollWidth > n.clientWidth + 1 && getComputedStyle(n).display !== "inline")
            .map((n) => n.className || n.tagName);
          // What is wider than the panel scrolls inside it, for the keyboard too.
          const table = pop.querySelector<HTMLElement>(".rows");
          const more = !!table && (table.scrollWidth > table.clientWidth || table.scrollHeight > table.clientHeight);
          // A sign centred in its button spills on both sides, which its scroll width tells only half of.
          const x = pop.querySelector(".x") as HTMLElement;
          const sign = document.createRange();
          sign.selectNodeContents(x);
          return {
            cut,
            spilt: Math.max(0, sign.getBoundingClientRect().width - x.clientWidth),
            inside: left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight + 1,
            sideways: document.documentElement.scrollWidth - innerWidth,
            reachable: !more || table?.tabIndex === 0,
          };
        });
        expect(found, `${path} ${choice}`).toEqual({ cut: [], spilt: 0, inside: true, sideways: 0, reachable: true });
      }
    }
  });

test(
  "a bag with more versions than fit says how many, and each can be reached",
  { tag: "@light" },
  async ({ page }, { project }) => {
    const { popup, pick } = await openChart(page);
    const table = popup.getByRole("group", { name: "Versions" });
    const count = popup.getByText(/^\d versions$/);
    await pick.selectOption({ label: MAX });
    await expect(table).toBeVisible();
    await expect(count).toHaveCount(0);

    await pick.selectOption({ label: "Ctactical CT21 Plus" });
    await expect(count).toHaveText("8 versions");
    await expect(count).toBeInViewport({ ratio: 1 });
    const last = popup.locator("tr").last();
    await expect(last).not.toBeInViewport();
    if (project.name.startsWith("phone")) {
      const touch = await fingers(page);
      const box = await still(table);
      const x = box.x + box.width / 2;
      for (let swipe = 0; swipe < 3; swipe++) {
        await touch("touchStart", [x, box.y + box.height - 20]);
        for (let i = 1; i <= 8; i++) await touch("touchMove", [x, box.y + box.height - 20 - i * 20]);
        await touch("touchEnd");
      }
    } else {
      await table.focus();
      await page.keyboard.press("End");
    }
    await expect(last).toBeInViewport({ ratio: 0.99 });
    await expect(popup).toBeVisible();
  },
);

test("with reduced motion the panel and the page move at once", { tag: "@phone-light" }, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { plot, popup, pick, id } = await openChart(page);
  // A bag at the foot of the window, which the panel would cover.
  const last = await id(MAX);
  await pick.selectOption("0");
  await expect(popup).toBeVisible();
  await expect(popup).toHaveCSS("transition-duration", "0s");
  await plot
    .locator(`[data-point="${last}"] .build-dot`)
    .last()
    .evaluate((el) => {
      el.scrollIntoView({ block: "end", behavior: "instant" });
      scrollBy({ top: 40, behavior: "instant" });
    });
  const moves = await pick.evaluate(async (select: HTMLSelectElement, id) => {
    const start = scrollY;
    select.value = id;
    select.dispatchEvent(new Event("change"));
    const now = scrollY;
    await new Promise((resolve) => setTimeout(resolve, 500));
    return { start, now, later: scrollY };
  }, last);
  expect(moves.now).toBeGreaterThan(moves.start);
  expect(moves.later).toBe(moves.now);
});

test("the open popup passes axe", async ({ page }) => {
  const { popup, pick } = await openChart(page);
  await pick.selectOption({ label: MAX });
  await expect(popup).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).include("#vplot").analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
});
