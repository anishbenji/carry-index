import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { fabricLists } from "../apps/web/build/later-cards.ts";
import { CARDS_IN_HTML } from "../apps/web/src/routes.ts";
import { makerId } from "../apps/web/src/scripts/listing-rules.ts";
import type { GuideUnit } from "../apps/web/test/density-guides.ts";
import { guidesFor } from "../apps/web/test/density-guides.ts";
import { FABRIC_PAGES } from "../packages/deploy/src/fabric-pages.ts";
import type { PublicModel } from "../packages/schema/src/public.ts";
import { chartedBags, hasVolume, listedBags } from "./charted-bags.ts";
import { exportedListing, exportedModels } from "./drawing-catalogue.ts";
import { ONE_PAGE_LIST } from "./one-page.ts";
import { still } from "./placed.ts";
import { gotoReady, paged, watch } from "./ready.ts";

const LISTS = ["/backpacks", "/backpacks/uhmwpe", "/slings", "/pouches", "/totes", "/duffels"];

/** The guides the chart on `path` draws for the versions the exported catalogue lists there. */
function guides(path: string, unit: GuideUnit): number[] {
  const builds = listedBags(path).flatMap((m) => m.builds);
  return guidesFor(path.startsWith("/backpacks") ? "backpacks" : "slings", unit, builds);
}

/** The first filter a reader can press: a volume, or a fabric on a list whose one volume choice is hidden (`/pouches`). */
const firstFilter = (page: Page) =>
  page.locator("[data-volume]:visible, .facets fieldset:not([data-volume-group]) button:visible").first();

/** How many tests share a list's bags, so a new bag makes one of them one bag longer. */
const bagParts = (path: string) => (path === "/backpacks" ? 4 : 2);
for (const { path, width, part } of LISTS.flatMap((path) =>
  [320, 390, 1280].flatMap((width) => Array.from({ length: bagParts(path) }, (_, i) => ({ path, width, part: i + 1 }))),
))
  test(`every bag on ${path} is identifiable by touch and keyboard at ${width} (part ${part} of ${bagParts(path)})`, async ({
    browser,
    request,
    baseURL,
  }) => {
    // Without motion, as the page moves by itself when the panel would cover a bag, and a tap on a moving page misses.
    const page = await browser.newPage({
      baseURL: baseURL ?? "",
      hasTouch: true,
      reducedMotion: "reduce",
      viewport: { width, height: 844 },
    });
    const errors = await watch(page);
    await gotoReady(page, `${path}#map`);
    await page.locator("#vplot").scrollIntoViewIfNeeded();
    const pick = page.locator("#vplot select");
    const { length: total } = await chartedBags(request, path);
    await expect(pick.locator("option")).toHaveCount(total + 1);
    const from = Math.floor((total * (part - 1)) / bagParts(path));
    const to = Math.floor((total * part) / bagParts(path));
    expect(to).toBeGreaterThan(from);
    const options = await pick
      .locator("option")
      .evaluateAll((all) => all.map((o) => ({ id: (o as HTMLOptionElement).value, name: o.textContent })));
    const names = new Map(options.map(({ id, name }) => [id, name]));
    // Each bag picked is drawn over the rest, so a part first picks the other parts' bags, for the same chart as one
    // walk through them all.
    const choose = (ids: string[]) =>
      pick.evaluate((select: HTMLSelectElement, ids) => {
        for (const id of ids) {
          select.value = id;
          select.dispatchEvent(new Event("change"));
        }
      }, ids);
    const output = page.locator("#vplot output");
    const ids = options.slice(1).map(({ id }) => id);
    await choose(ids.slice(0, from));
    await pick.focus();
    for (const id of ids.slice(from, to)) {
      await pick.press("ArrowDown");
      await expect(page.locator("#vplot .hot")).toHaveAttribute("data-point", id);
      await expect(output).toContainText(names.get(id) ?? "missing option");
      // A version's weight ends its entry: a version of two fabrics has " / " in its name.
      const builds =
        (await output.textContent())
          ?.split(" · ")
          .pop()
          ?.split(/(?<=\d\s(?:g|lb)) \/ /) ?? [];
      for (const build of builds) expect(build).toMatch(/\d\s(?:g|lb)$/);
      expect(new Set(builds).size).toBe(builds.length);
    }
    await choose(ids.slice(to));
    // No Home key in this test: on a Mac it scrolls the page, which can still be moving at the first tap.
    await pick.selectOption("-1");
    // A tap within 3 px of the last one picks the next bag there, so a part's taps start on the bag before its own.
    const start = Math.max(from - 1, 0);
    await choose(Array.from({ length: start }, (_, i) => String(i)));
    for (let i = start; i < to; i++) {
      const mark = page.locator(`#vplot [data-point="${i}"] .build-dot`).last();
      // The popup of a bag picked out of view moves with the scroll, a frame later.
      await mark.evaluate((e) => {
        e.scrollIntoView({ block: "center" });
        return new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      });
      const box = await mark.boundingBox();
      if (!box) throw Error("missing dot");
      const at = [box.x + box.width / 2, box.y + box.height / 2] as const;
      // On a wide screen the last bag's popup can lie over this one, and a reader closes it first.
      const covered = await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest(".pop"), at);
      if (covered) await page.locator("#vplot .pop").getByRole("button", { name: "Close" }).tap();
      await page.touchscreen.tap(...at);
      await expect(
        page.locator("#vplot").getByRole("group", { name: names.get(String(i)) ?? "missing option", exact: true }),
      ).toBeVisible();
      await expect(pick).toHaveValue(String(i));
      await expect(output).toContainText(names.get(String(i)) ?? "missing option");
    }
    expect(errors).toEqual([]);
    await page.close();
  });

// Safari sends no click for a tap whose mark is taken out of the page, even to be put straight back, before the click.
test("a tap on a chosen or a compared bag leaves its mark in place until the click", { tag: "@once" }, async ({
  browser,
  baseURL,
}) => {
  const page = await browser.newPage({ baseURL: baseURL ?? "", hasTouch: true, viewport: { width: 390, height: 844 } });
  const errors = await watch(page);
  await gotoReady(page, "/slings#map");
  const plot = page.locator("#vplot");
  await plot.scrollIntoViewIfNeeded();
  const pick = plot.locator("select");
  await expect(plot.locator("[data-point]").first()).toBeVisible();
  const tap = async (id: string) => {
    const mark = plot.locator(`[data-point="${id}"]`);
    await mark.evaluate((g) => {
      g.scrollIntoView({ block: "center" });
      const seen: string[] = [];
      Object.assign(window, { seen });
      const moves = new MutationObserver((all) => {
        if (all.some((m) => [...m.removedNodes].includes(g))) seen.push("moved");
      });
      moves.observe(g.parentNode as Node, { childList: true });
      window.addEventListener("pointerdown", () => seen.push("down"), { capture: true, once: true });
      // The mark may move once the click has chosen its bag.
      const click = () => {
        seen.push("click");
        moves.disconnect();
      };
      window.addEventListener("click", click, { capture: true, once: true });
    });
    const box = await still(mark.locator(".build-dot").last());
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { seen: string[] }).seen))
      .toEqual(["down", "click"]);
    await expect(pick).toHaveValue(id);
  };
  await pick.selectOption("0");
  await tap("0");
  for (const id of ["1", "2"]) {
    await pick.selectOption(id);
    await plot.locator(".plot-zoom").getByRole("button", { name: "Add to compare" }).tap();
  }
  await pick.selectOption("-1");
  await tap("1");
  // An iPad with a trackpad: its pointer rests on a mark while a finger taps.
  await pick.selectOption("-1");
  await expect(plot.locator("output")).not.toHaveClass(/pinned/);
  await expect(plot.locator(".pop")).toBeHidden();
  await plot.locator('[data-point="1"] .build-dot').last().hover();
  await expect(plot.locator("output")).toHaveClass(/pinned/);
  await expect(plot.locator(".pop")).toBeVisible();
  await tap("1");
  expect(errors).toEqual([]);
  await page.close();
});

// A finger never lands twice on the same pixel, and a reader may scroll to the details and back between two taps.
test("tapping a pile of bags reaches each of them, the one aimed at first", { tag: "@once" }, async ({
  browser,
  baseURL,
}) => {
  const page = await browser.newPage({ baseURL: baseURL ?? "", hasTouch: true, viewport: { width: 320, height: 844 } });
  const errors = await watch(page);
  await gotoReady(page, "/backpacks#map");
  const plot = page.locator("#vplot");
  const pick = plot.locator("select");
  await expect(plot.locator("[data-point]").first()).toBeVisible();
  const id = async (name: string) => (await pick.locator("option", { hasText: name }).getAttribute("value")) ?? "";
  const [gr0, ruck] = [await id("GORUCK GR0 X-Pac 16L"), await id("GORUCK Bullet Ruck Laptop 16L")];
  /** The middle of each bag's marks, from the drawing's corner. */
  const marks = await plot.locator("svg.chart").evaluate((svg) => {
    const from = svg.getBoundingClientRect();
    return [...svg.querySelectorAll<SVGGElement>("[data-point]")].map((bag) => ({
      id: bag.dataset.point ?? "",
      dots: [...bag.querySelectorAll(".build-dot")].map((dot) => {
        const box = dot.getBoundingClientRect();
        return { x: box.x + box.width / 2 - from.x, y: box.y + box.height / 2 - from.y };
      }),
    }));
  });
  const main = (bag: string) => marks.find((m) => m.id === bag)?.dots.at(-1) ?? { x: Number.NaN, y: Number.NaN };
  /** Where the last tap fell on the drawing. */
  let landed = { x: 0, y: 0 };
  const tap = async (x: number, y: number) => {
    const box = await plot.locator("svg.chart").boundingBox();
    if (!box) throw Error("missing chart");
    // Safari cuts a tap down to a whole pixel, which can bring another bag nearer: tap on whole ones.
    const at = [Math.round(box.x + x), Math.round(box.y + y)] as const;
    await page.touchscreen.tap(...at);
    landed = { x: at[0] - box.x, y: at[1] - box.y };
    return pick.inputValue();
  };
  await plot.locator(`[data-point="${gr0}"]`).evaluate((bag) => bag.scrollIntoView({ block: "center" }));

  // Two bags with overlapping marks: a tap nearer the first, then one on the middle of the second, under 3 px away.
  const [aim, beside] = [main(gr0), main(ruck)];
  const step = 2 / Math.hypot(beside.x - aim.x, beside.y - aim.y);
  expect(await tap(aim.x + (beside.x - aim.x) * step, aim.y + (beside.y - aim.y) * step)).toBe(ruck);
  expect(await tap(aim.x, aim.y)).toBe(gr0);

  // Once the choice is cleared, a tap starts again with the nearest bag.
  await pick.selectOption("-1");
  expect(await tap(aim.x, aim.y)).toBe(gr0);

  await pick.selectOption("-1");
  const pile = marks.filter((m) => m.dots.some((d) => Math.hypot(d.x - aim.x, d.y - aim.y) < 9)).map((m) => m.id);
  expect(pile.length).toBeGreaterThan(2);
  let taps = 0;
  const next = async () => {
    const chosen = await tap(aim.x + (taps++ % 2 ? 1 : -1), aim.y);
    await page.evaluate((by) => scrollBy(0, by), taps % 2 ? -40 : 40);
    return chosen;
  };
  // Each bag once, the nearest to the first tap first, then the first again, and the same way round a second time.
  const round = [await next()];
  const { x, y } = landed;
  for (let bag = await next(); !round.includes(bag); bag = await next()) round.push(bag);
  const away = (bag: string) =>
    Math.min(...(marks.find((m) => m.id === bag)?.dots ?? []).map((d) => Math.hypot(d.x - x, d.y - y)));
  expect(round.filter((bag) => pile.includes(bag))).toEqual(pile.toSorted((a, b) => away(a) - away(b)));
  const again = [round[0]];
  while (again.length < round.length) again.push(await next());
  expect(again).toEqual(round);
  expect(await next()).toBe(round[0]);

  // Zooming moves the marks, so a tap on the same place starts again with the nearest bag.
  await pick.selectOption("-1");
  expect(await tap(aim.x, aim.y)).toBe(gr0);
  // The event a trackpad pinch sends: Playwright has no wheel in a phone-size WebKit.
  await plot.locator("svg.chart").evaluate((svg, { x, y }) => {
    const box = svg.getBoundingClientRect();
    const at = { clientX: box.x + x, clientY: box.y + y };
    svg.dispatchEvent(new WheelEvent("wheel", { ...at, ctrlKey: true, deltaY: -40, bubbles: true, cancelable: true }));
  }, aim);
  await expect(plot.getByRole("button", { name: "Reset" })).toBeEnabled();
  await expect(plot.locator("svg.chart")).toHaveAttribute("aria-busy", "false");
  expect(await tap(aim.x, aim.y)).toBe(gr0);
  expect(errors).toEqual([]);
  await page.close();
});

test("the chart retries its module and data, follows the list and keeps the selection across units", async ({
  page,
}) => {
  let scripts = 0;
  const data: string[] = [];
  // The live deploy check refuses any query string but a drawing's own version, so a retry must not add one.
  const queries: string[] = [];
  await page.route("**/assets/weight-chart-*", (route) => {
    const url = new URL(route.request().url());
    if (url.search) queries.push(url.search);
    const script = url.pathname.endsWith(".js");
    return (script ? ++scripts : data.push(url.pathname)) === 1 ? route.abort() : route.continue();
  });
  await gotoReady(page, "/backpacks?volume=20-24");
  expect([scripts, data]).toEqual([0, []]);
  const frame = page.locator("#vplot");
  const own = await frame.getAttribute("data-json");
  await frame.scrollIntoViewIfNeeded();
  await expect(frame.locator("[data-dim]").first()).toBeAttached();
  expect([scripts, data]).toEqual([2, [own, own]]);
  expect(queries).toEqual([]);
  const select = frame.locator("select");
  await select.selectOption({ index: 1 });
  const chosen = await select.inputValue();
  await page.locator('[data-units-set="imperial"]').click();
  await expect(frame.locator("output")).toContainText("lb");
  await expect(select).toHaveValue(chosen);
  await frame.getByRole("button", { name: "Clear filters" }).click();
  await expect(frame.locator("[data-dim]")).toHaveCount(0);
  await expect(page).not.toHaveURL(/volume=/);
});

// The size check holds each page's own file to its limit (ADR-0017), so a page may load no other, and none early.
for (const path of [
  "/backpacks",
  "/slings",
  "/pouches",
  "/totes",
  "/duffels",
  ...FABRIC_PAGES.map(({ id }) => `/backpacks/${id}`),
])
  test(`the chart on ${path} loads its own data file and no other, only as it comes near`, { tag: "@once" }, async ({
    page,
  }) => {
    const loaded: string[] = [];
    page.on("request", (request) => {
      const { pathname } = new URL(request.url());
      // A list's later cards and its airline summary and rules are not the chart's.
      if (pathname.endsWith(".json") && !/\/(?:later-(?:index|data)|summary|rules)-/.test(pathname))
        loaded.push(pathname);
    });
    await gotoReady(page, path);
    await page.waitForLoadState("networkidle");
    const frame = page.locator("#vplot");
    // The chart loads within 500 px of the screen, so the wait above says something only while it is further away.
    expect(await frame.evaluate((el) => el.getBoundingClientRect().top - innerHeight)).toBeGreaterThan(500);
    expect(loaded).toEqual([]);

    const own = await frame.getAttribute("data-json");
    const svg = frame.locator("svg.chart");
    await frame.scrollIntoViewIfNeeded();
    await expect(svg).toHaveAttribute("aria-busy", "false");
    expect(loaded).toEqual([own]);

    await page.locator('[data-units-set="imperial"]').click();
    const theme = page.locator("[data-theme-cycle]");
    await theme.click();
    await theme.click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await frame.locator("select").selectOption({ index: 1 });
    await expect(frame.locator("output")).toContainText("lb");
    await frame.getByRole("button", { name: "Zoom in" }).click();
    await page.locator("[data-facets-open]").click();
    await firstFilter(page).click();
    await expect(page).toHaveURL(path === "/pouches" ? /maker=/ : /volume=/);
    await frame.scrollIntoViewIfNeeded();
    await expect(frame.getByRole("button", { name: "Clear filters" })).toBeVisible();
    await expect(svg).toHaveAttribute("aria-busy", "false");
    await page.waitForLoadState("networkidle");
    // Choosing a bag asked for the popup's details, once.
    expect(loaded).toEqual([own, await frame.getAttribute("data-details")]);
  });

test("the slings chart names the Type it follows, Clear filters resets the list, and a Type drops a chosen bag it leaves out", async ({
  page,
  request,
}) => {
  const { length: total } = await chartedBags(request, "/slings");
  await gotoReady(page, "/slings?type=crossbody#map");
  const frame = page.locator("#vplot");
  await frame.scrollIntoViewIfNeeded();
  await expect(frame.locator("[data-dim]").first()).toBeAttached();
  const shown = await frame.locator("[data-point]:not([data-dim])").count();
  await expect(frame.locator("b")).toHaveText(`Crossbodies · ${shown} of ${total}`);
  await frame.getByRole("button", { name: "Clear filters" }).click();
  await expect(frame.locator("b")).toHaveText(`All bags · ${total} of ${total}`);
  await expect(frame.locator("[data-dim]")).toHaveCount(0);
  const type = page.getByLabel("Type", { exact: true });
  await expect(type).toHaveValue("");
  await expect(page).not.toHaveURL(/type=/);

  // A paged list, with a bag chosen before the filter: `FILTERED` does this only on a list with one page.
  expect(await paged(request, "/slings")).toBe(true);
  const other = exportedModels().find((model) => model.category === "sling" && hasVolume(model))?.slug;
  const pick = frame.locator("select");
  const hint = await frame.locator("output").textContent();
  const chosen = (await frame.locator(`[data-m="${other}"]`).getAttribute("data-point")) ?? "";
  await page.locator("[data-facets-open]").click();
  await pick.selectOption(chosen);
  await expect(frame.locator(".hot")).toHaveAttribute("data-m", other ?? "");
  await type.selectOption("crossbody");
  await expect(frame.locator("b")).toHaveText(`Crossbodies · ${shown} of ${total}`);
  await expect(frame.locator("svg.chart")).toHaveAttribute("aria-busy", "false");
  await expect(frame.locator(`[data-m="${other}"]`)).toHaveAttribute("data-dim");
  await expect(pick).toHaveValue("-1");
  await expect(frame.locator(".hot")).toHaveCount(0);
  await expect(frame.locator("svg.chart")).not.toHaveClass(/active/);
  await expect(frame.locator("output")).toHaveText(hint ?? "");
});

for (const kind of ["script", "data"])
  test(`a missing chart ${kind} leaves a readable picture and working list`, async ({ page }) => {
    let tries = 0;
    await page.route("**/assets/weight-chart-*", (route) => {
      if (!new URL(route.request().url()).pathname.endsWith(kind === "script" ? ".js" : ".json"))
        return route.continue();
      tries++;
      return route.fulfill({ status: 404 });
    });
    await gotoReady(page, "/backpacks#map");
    await page.locator("#vplot").scrollIntoViewIfNeeded();
    await expect.poll(() => tries).toBe(2);
    await expect(page.locator("#vplot select")).toBeHidden();
    await expect(page.locator("#vplot .plot-controls")).toHaveAttribute("inert", "");
    await expect
      .poll(() => page.locator("#vplot img").evaluate((el) => (el as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
    await page.locator("[data-facets-open]").click();
    await page.locator('[data-volume="20-24"]').click();
    await expect(page).toHaveURL(/volume=20-24/);
  });

for (const [path, width] of LISTS.flatMap((path) => [390, 1280].map((width) => [path, width] as const))) {
  test(`loading the chart at the map link causes no shift on ${path} at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.addInitScript(() => {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const shift = entry as PerformanceEntry & { value: number; hadRecentInput: boolean };
          if (!shift.hadRecentInput) document.documentElement.dataset.shift = String(shift.value);
        }
      }).observe({ type: "layout-shift", buffered: true });
    });
    await gotoReady(page, `${path}#map`);
    await page.locator("#vplot [data-point]").first().waitFor();
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(await page.locator("html").getAttribute("data-shift")).toBeNull();
  });
  test(`Clear filters appears without moving the picker or the chart on ${path} at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await gotoReady(page, `${path}#map`);
    await page.locator("#vplot [data-point]").first().waitFor();
    const clear = page.locator("#vplot .plot-controls button");
    await expect(clear).toBeHidden();
    const places = () =>
      page.locator("#vplot").evaluate((plot) =>
        ["select", "svg.chart"].map((part) => {
          const top = plot.querySelector(part)?.getBoundingClientRect().top ?? Number.NaN;
          return Math.round(top - plot.getBoundingClientRect().top);
        }),
      );
    const before = await places();
    await page.locator("[data-facets-open]").click();
    await firstFilter(page).click();
    await expect(clear).toBeVisible();
    expect(await places()).toEqual(before);
  });
  test(`every density guide has a caption beyond the full range in both units on ${path} at ${width}`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await gotoReady(page, `${path}#map`);
    const svg = page.locator("#vplot svg.chart");
    const bags = await chartedBags(request, path);
    for (const unit of ["g/L", "L/lb"] as const) {
      const rates = guides(path, unit);
      if (unit === "L/lb") await page.locator('[data-units-set="imperial"]').click();
      await expect(svg.locator("text").filter({ hasText: unit })).toHaveText(rates.map((v) => `${v} ${unit}`));
      const rays = svg.locator(".ray");
      await expect(rays).toHaveCount(rates.length);
      // Read in one step: the chart can draw again as it loads, and a line it has replaced has no colour.
      const colours = await svg.evaluate((chart) =>
        [...chart.querySelectorAll(".ray")].map((line) => getComputedStyle(line).stroke),
      );
      expect(new Set(colours).size).toBe(rates.length);
      await expect(svg.locator("[data-point]")).toHaveCount(bags.length);
      const drawn = await svg
        .locator("[data-point]")
        .evaluateAll((all) => all.map((bag) => bag.getAttribute("data-m")));
      expect(new Set(drawn)).toEqual(new Set(bags));
      if (path === "/backpacks")
        // Counts the bags without a name, so a new bag that has one changes nothing here. Picking or tapping one shows it.
        await expect(svg.locator("[data-point]:not(:has(text))")).toHaveCount(width === 390 ? 186 : 149);
      else {
        const unnamed = await svg
          .locator("[data-point]:not(:has(text))")
          .evaluateAll((bags) =>
            bags.map((bag) =>
              document
                .querySelector(`#vplot option[value="${(bag as SVGElement).dataset.point}"]`)
                ?.textContent?.trim(),
            ),
          );
        // The owner accepted these without a name (24 Dec 2026; with hip packs, 26 Dec 2026), and left
        // those of later bags to the content director. Picking or tapping one still shows it.
        const accepted =
          width === 390
            ? [
                "ALPAKA Bravo Sling Max V2",
                ...(unit === "L/lb" ? ["ALPAKA Flight Satchel"] : []),
                "ALPAKA Flight Sling (1L)",
                "ALPAKA Flight Sling (2L)",
                "ALPAKA Flight Sling Pro (2.5L)",
                "ALPAKA Flow Satchel (10L)",
                "ALPAKA Flow Satchel (2L)",
                "ALPAKA Flow Satchel (4L)",
                "ALPAKA Metro Sling Max",
                "ALPAKA Metro Sling V2",
                "ALPAKA Momentum Sling",
                "Able Carry Core Sling",
                "Able Carry Core Sling Mini",
                "Aer City Sling 3",
                "Aer Day Sling 4",
                "Aer Day Sling 4 Max",
                "Aer Pro Sling",
                "Aer Street Sling",
                "Aer Tech Sling 3",
                "Bellroy Classic Sling 3L",
                "Bellroy Classic Sling 5L",
                "Bellroy Essentials Sling",
                "Bellroy Lite Sling Mini 4L",
                "Bellroy Tokyo Side Bag 1L",
                "Bellroy Transit Sling 5L",
                "Bellroy Venture Hip Pack 1.5L",
                "Bellroy Venture Ready Sling 4L",
                "Bellroy Venture Sling 10L Camera Edition",
                "Bellroy Venture Sling 6L",
                "Bellroy Venture Travel Crossbody 3L",
                "Black Ember Grip Sling 09",
                "Black Ember KOMPAK",
                "Boundary Supply Rift Sling 4.5L",
                "DSPTCH Unit Shoulder Bag",
                "EVERGOODS CIVIC Access Sling 1L",
                "EVERGOODS CIVIC Access Sling 2L",
                "EVERGOODS MOUNTAIN Hip Pack 3.5L",
                "Fyro Citta Sling 1L",
                "Fyro Citta Sling 3L",
                "Minaal Crossbody 2.0 Bag",
                "Mission Workshop Spar Ultra",
                "Moment Everything Sling 4L",
                "NIID NEO N1L",
                ...(unit === "g/L" ? ["NIID NEO N2"] : []),
                "Nomatic System Hybrid Sling 3L",
                "Orbitkey Urban Sling Mini 2L",
                "Patagonia Atom Sling 8L",
                "Peak Design City Sling 2L",
                "Peak Design Everyday Sling 10L",
                ...(unit === "L/lb" ? ["Peak Design Everyday Sling 3L"] : []),
                "Peak Design Everyday Sling 6L",
                "Peak Design Outdoor Sling 2L",
                "Peak Design Outdoor Sling 7L",
                "Pioneer Carry A4U Sling 2.0",
                "Pioneer Carry Safari Sling",
                "Rework Gear Toshi Sling 2.5L V2",
                "Rework Gear Toshi Sling 5L V2",
                "Rework Gear Toshi Sling 6L V2",
                "TOM BIHN Side Effect",
                ...(unit === "g/L" ? ["TOM BIHN Side Hustle"] : []),
                "Thule Aion Sling Bag 2L",
                "WaterField Designs Shinjuku Sling",
                "WaterField Designs Traverse Sling",
                "tomtoc Aviator-T33 Chest Bag 1.5L",
                "tomtoc Aviator-T33 Chest Bag 2.5L",
                "tomtoc Aviator-T33 Chest Bag 3.5L",
                "tomtoc Aviator-T35 X-Pac Chest Bag 1.5L",
                "tomtoc Aviator-T35 X-Pac Chest Bag 2.5L",
                "tomtoc Aviator-T35 X-Pac Chest Bag 3.5L",
                "tomtoc Aviator-T37 Travel Crossbody Bag 1.3L",
                "tomtoc Explorer-T21 Sling Bag L",
                "tomtoc Explorer-T21 Sling Bag S",
                "tomtoc Navigator-T24 Sling Bag 7L",
                "tomtoc UrbanEX-T30 Sling Bag 10L",
                "tomtoc Wander-T26 Daily Sling Bag",
              ]
            : [
                "ALPAKA Flight Sling (1L)",
                "ALPAKA Flight Sling Pro (2.5L)",
                "ALPAKA Flow Satchel (4L)",
                "ALPAKA Metro Sling Max",
                "ALPAKA Metro Sling V2",
                "ALPAKA Momentum Sling",
                "Able Carry Core Sling",
                "Able Carry Core Sling Mini",
                "Aer Day Sling 4",
                "Aer Go Sling 2",
                "Aer Street Sling",
                "Bellroy Classic Sling 3L",
                "Bellroy Classic Sling 5L",
                "Bellroy Essentials Sling",
                "Bellroy Tokyo Side Bag 1L",
                "Bellroy Transit Sling 5L",
                "Bellroy Venture Hip Pack 1.5L",
                "Bellroy Venture Ready Sling 2.5L",
                "Bellroy Venture Travel Crossbody 3L",
                "Boundary Supply Rift Sling 4.5L",
                "EVERGOODS MOUNTAIN Hip Pack 3.5L",
                "Fyro Citta Sling 1L",
                "Minaal Crossbody 2.0 Bag",
                "Nomatic System Hybrid Sling 3L",
                "Orbitkey Urban Sling Mini 2L",
                "Peak Design City Sling 2L",
                "Pioneer Carry A4U Sling 2.0",
                "Pioneer Carry Safari Sling",
                "Rework Gear Toshi Sling 2.5L V2",
                "Rework Gear Toshi Sling 5L V2",
                "Thule Aion Sling Bag 2L",
                "WaterField Designs Traverse Sling",
                "tomtoc Aviator-T33 Chest Bag 1.5L",
                "tomtoc Aviator-T33 Chest Bag 2.5L",
                "tomtoc Aviator-T35 X-Pac Chest Bag 1.5L",
                "tomtoc Aviator-T35 X-Pac Chest Bag 2.5L",
                "tomtoc Explorer-T21 Sling Bag L",
                "tomtoc Explorer-T21 Sling Bag S",
                "tomtoc UrbanEX-T30 Sling Bag 10L",
              ];
        // The owner accepted the Access Pouch on a phone (27 Dec 2026: "Yes for 1-9") and left later bags to the content
        // director.
        const pouches =
          width === 390
            ? [
                "ALPAKA Flight Pouch",
                ...(unit === "g/L" ? ["Bellroy Lite Tech Kit"] : []),
                "Bellroy Tech Kit Compact",
                "EVERGOODS CIVIC Access Pouch 0.5L",
                ...(unit === "L/lb"
                  ? ["EVERGOODS CIVIC Access Pouch 1L", "tomtoc Light-T12 Electronic Accessory Pouch 1.8L"]
                  : []),
                "tomtoc Light-T12 Electronic Accessory Pouch 1L",
              ]
            : [];
        const uhmwpe = width === 390 && unit === "L/lb" ? ["EVERGOODS CIVIC Travel Bag 26L"] : [];
        const totes =
          width === 390
            ? { "g/L": ["ALPAKA Flight Tote (M)"], "L/lb": ["Bellroy Tokyo Totepack Compact 14L"] }[unit]
            : [];
        // The Matador two overlap on a phone.
        const duffels =
          width === 390
            ? ["Matador 30L Packable Duffel", "Matador FreeFly Packable Duffle", "Peak Design Travel Weekender 25L"]
            : [];
        expect(unnamed.sort()).toEqual(
          path === "/slings"
            ? accepted
            : path === "/pouches"
              ? pouches
              : path === "/totes"
                ? totes
                : path === "/duffels"
                  ? duffels
                  : path === "/backpacks/uhmwpe"
                    ? uhmwpe
                    : [],
        );
      }
    }
  });
}
for (const [path, types, fabric, label] of [
  ["/backpacks", ["backpack"], "x-pac", "X-Pac"],
  ["/slings", ["sling", "crossbody", "hip-pack"], "x-pac", "X-Pac"],
  // Every pouch comes in X-Pac, so that filter would dim none.
  ["/pouches", ["pouch"], "uhmwpe", "UHMWPE"],
] as const)
  test(`a fabric filter leaves every bag on ${path} marked in that fabric's colour`, async ({ page, request }) => {
    await gotoReady(page, `${path}?fabric=${fabric}#map`);
    // A list on one page asks before it takes a shared filter.
    if (!(await paged(request, path)))
      await page.getByRole("button", { name: "Apply shared filters and sort" }).click();
    const plot = page.locator("#vplot");
    await plot.locator("[data-dim]").first().waitFor();
    const { bags, wrong } = await plot.evaluate((root, label) => {
      const key = [...root.querySelectorAll<HTMLElement>("small span")].find((s) => s.textContent === label);
      const colour = key?.style.getPropertyValue("--ink");
      if (!colour) throw Error("missing key");
      const bags = [...root.querySelectorAll<SVGElement>("[data-point]:not([data-dim])")];
      const colours = (mark: Element) =>
        ["fill", "stroke"].flatMap((paint) => {
          const value = mark.getAttribute(paint) ?? "";
          const mix = /^url\((#.+)\)$/.exec(value)?.[1];
          return mix
            ? [...root.querySelectorAll(`linearGradient${mix} > stop`)].map((stop) => stop.getAttribute("stop-color"))
            : [value];
        });
      return {
        bags: bags.map((bag) => bag.dataset.m),
        wrong: bags
          .filter((bag) => ![...bag.querySelectorAll(".build-dot")].flatMap(colours).includes(colour))
          .map((bag) => bag.dataset.m),
      };
    }, label);
    // The rest are dimmed. A bag stays when any of its versions is in the fabric.
    const matching = exportedModels().filter(
      (m) =>
        hasVolume(m) &&
        types.some((type) => type === m.category) &&
        m.builds.some((b) => [b.fabric, ...(b.alsoFabrics ?? [])].includes(fabric)),
    );
    expect(bags.length).toBeGreaterThan(0);
    expect(bags.sort()).toEqual(matching.map(({ slug }) => slug).sort());
    expect(wrong).toEqual([]);
  });

/**
 * Two lists of one volume and one filter each: the pouches, on one page or more as they are published, and the sample that
 * always fits on one page (`one-page.ts`). `none` is a volume no bag of the list comes near, whatever its values are.
 */
const FILTERED = [
  {
    name: "the pouches",
    path: "/pouches",
    key: "fabric",
    none: "46-",
    bags: () => exportedModels().filter(({ category }) => category === "pouch"),
    values: ({ builds }: PublicModel) => builds.flatMap((b) => [b.fabric, ...(b.alsoFabrics ?? [])]),
  },
  {
    name: "a list on one page",
    path: ONE_PAGE_LIST,
    key: "maker",
    none: "0-9",
    bags: () => (fabricLists(exportedModels())[0]?.models ?? []).slice(0, CARDS_IN_HTML),
    values: ({ brand, collab }: PublicModel) => [brand, ...(collab ? [collab] : [])].map(makerId),
  },
];
for (const [list, some] of FILTERED.flatMap((list) => [false, true].map((some) => [list, some] as const)))
  test(`a filter that leaves ${some ? "a few" : "none"} of ${list.name} drops the chosen bag, and clearing it brings every bag back`, async ({
    page,
    request,
  }) => {
    const bags = list
      .bags()
      .filter(hasVolume)
      .map((model) => ({ slug: model.slug, values: list.values(model) }));
    // The value the fewest bags have leaves a few, however many bags are added.
    const filter = some
      ? bags
          .flatMap(({ values }) => values)
          .map((value) => ({
            query: `${list.key}=${value}`,
            left: bags
              .filter((p) => p.values.includes(value))
              .map((p) => p.slug)
              .sort(),
          }))
          .reduce((a, b) => (b.left.length < a.left.length ? b : a))
      : { query: `${list.key}=${bags[0]?.values[0]}&volume=${list.none}`, left: [] };
    const matches = filter.left.length;
    expect(matches).toBeLessThan(bags.length);
    const other = bags.find(({ slug }) => !filter.left.includes(slug))?.slug;
    // A list on one page asks before it takes a shared filter; a paged one takes it as it opens.
    const asks = !(await paged(request, list.path));
    if (list.path === ONE_PAGE_LIST) expect(asks).toBe(true);

    await gotoReady(page, `${list.path}?${filter.query}#map`);
    const plot = page.locator("#vplot");
    await plot.scrollIntoViewIfNeeded();
    const svg = plot.locator("svg.chart");
    const pick = plot.locator("select");
    const lit = plot.locator("[data-point]:not([data-dim])");
    const slugs = () => lit.evaluateAll((all) => all.map((el) => (el as SVGElement).dataset.m).sort());
    const nameless = () =>
      lit.evaluateAll((all) => all.filter((el) => !el.querySelector("text")).map((el) => (el as SVGElement).dataset.m));
    const hint = await plot.locator("output").textContent();
    const chosen = (await plot.locator(`[data-m="${other}"]`).getAttribute("data-point")) ?? "";
    const apply = page.getByRole("button", { name: "Apply shared filters and sort" });
    let before: (string | undefined)[] = [];
    if (asks) {
      await expect(lit).toHaveCount(bags.length);
      before = await nameless();
      await pick.selectOption(chosen);
      await expect(plot.locator(".hot")).toHaveAttribute("data-point", chosen);
      await apply.click();
    } else await expect(apply).toHaveCount(0);
    await expect(plot.locator(".plot-controls b")).toHaveText(new RegExp(` · ${matches} of ${bags.length}$`));
    await expect(svg).toHaveAttribute("aria-busy", "false");
    await expect(pick.locator("option")).toHaveCount(matches + 1);
    await expect(pick).toHaveValue("-1");
    await expect(plot.locator(".hot")).toHaveCount(0);
    await expect(svg).not.toHaveClass(/active/);
    await expect(plot.locator("output")).toHaveText(hint ?? "");
    expect(await slugs()).toEqual(filter.left);
    await expect(plot.locator("[data-dim] text")).toHaveCount(0);
    await expect(lit.filter({ has: page.locator("text") })).toHaveCount(matches);
    await expect(plot.getByRole("button", { name: "Zoom to these" })).toHaveAttribute(
      "aria-disabled",
      String(!matches),
    );
    // A dimmed mark takes no click.
    const mark = plot.locator(`[data-m="${other}"] .build-dot`).last();
    await mark.evaluate((el) => el.scrollIntoView({ block: "center" }));
    const box = await mark.boundingBox();
    if (!box) throw new Error("missing mark");
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(pick).toHaveValue("-1");
    if (matches) {
      // The list goes by name, which can order the bags differently from their slugs.
      const first = (await pick.locator("option").nth(1).getAttribute("value")) ?? "";
      await pick.selectOption(first);
      await expect(plot.locator(".hot")).toHaveAttribute("data-point", first);
      expect(filter.left).toContain(await plot.locator(".hot").getAttribute("data-m"));
    }

    await plot.getByRole("button", { name: "Clear filters" }).click();
    await expect(page).not.toHaveURL(new RegExp(`${list.key}=|fabric=|volume=`));
    await expect(plot.locator("[data-dim]")).toHaveCount(0);
    await expect(svg).toHaveAttribute("aria-busy", "false");
    await expect(pick.locator("option")).toHaveCount(bags.length + 1);
    expect(await slugs()).toEqual(bags.map(({ slug }) => slug).sort());
    const unnamed = await nameless();
    if (list.path === "/pouches")
      expect(unnamed).toEqual(
        page.viewportSize()?.width === 412
          ? ["bellroy-lite-tech-kit", "bellroy-tech-kit-compact", "tomtoc-light-t12-accessory-pouch-1l"]
          : [],
      );
    if (asks) expect(unnamed).toEqual(before);
    await pick.selectOption(chosen);
    await expect(plot.locator(".hot")).toHaveAttribute("data-m", other ?? "");
  });

/** A maker whose backpacks are all in one fabric other than nylon, so its filter leaves one colour in the chart's key and
 *  hides nylon, the first. */
function oneFabricMaker(): string {
  const fabrics = new Map<string, Set<string>>();
  for (const { brand, category, builds } of exportedModels()) {
    if (category !== "backpack") continue;
    const seen = fabrics.get(brand) ?? new Set();
    for (const b of builds) for (const fabric of [b.fabric, ...(b.alsoFabrics ?? [])]) seen.add(fabric);
    fabrics.set(brand, seen);
  }
  const [maker] = [...fabrics].find(([, seen]) => seen.size === 1 && !seen.has("nylon")) ?? [];
  if (!maker) throw new Error("no maker's backpacks are all in one fabric other than nylon");
  return makerId(maker);
}

test("a filter that hides fabric colours moves nothing below the chart's key", { tag: "@once" }, async ({ page }) => {
  const plot = page.locator("#vplot");
  const colours = plot.locator("small span:visible");
  const lines = () =>
    colours.evaluateAll((spans) => new Set(spans.map((span) => span.getBoundingClientRect().top)).size);
  const left = () => colours.first().evaluate((span) => span.getBoundingClientRect().left);
  /** The height under the drawing on a small phone, held sideways, then upright with larger text and with its own. */
  const depths = async () => {
    const found: number[] = [];
    for (const [width, height, text] of [
      [568, 320, "100%"],
      [320, 568, "150%"],
      [320, 568, "100%"],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.evaluate((size) => {
        document.documentElement.style.fontSize = size;
      }, text);
      found.push(
        await plot.evaluate(
          (el) =>
            el.getBoundingClientRect().bottom - (el.querySelector(".chart-wrap")?.getBoundingClientRect().bottom ?? 0),
        ),
      );
    }
    return found;
  };
  await gotoReady(page, "/backpacks#map");
  await plot.scrollIntoViewIfNeeded();
  await plot.locator("[data-point]").first().waitFor();
  const before = await depths();
  const all = await colours.allTextContents();
  const start = await left();
  expect(await lines(), "the key wraps before the filter").toBeGreaterThan(1);

  await gotoReady(page, `/backpacks?maker=${oneFabricMaker()}#map`);
  await plot.scrollIntoViewIfNeeded();
  await plot.locator("[data-dim]").first().waitFor();
  await expect(colours).toHaveCount(1);
  await expect(colours).not.toHaveText(all[0] ?? "");
  expect(await depths()).toEqual(before);
  expect(await left()).toBe(start);

  await plot.getByRole("button", { name: "Clear filters" }).click();
  await expect(colours).toHaveText(all);
  expect(await depths()).toEqual(before);
});

test("on a list of one fabric the chart names each version it gives a weight for", async ({ page }) => {
  const model = exportedListing().find((m) => new Set(m.builds.map((b) => b.weightGrams)).size > 1);
  if (!model) throw new Error("no UHMWPE bag has versions of different weights");
  await gotoReady(page, "/backpacks/uhmwpe#map");
  await page.locator("#vplot select").selectOption({ label: `${model.brand} ${model.name}` });
  const output = page.locator("#vplot output");
  for (const build of model.builds)
    await expect(output).toContainText(`${build.shortName ?? build.name} ${build.weightGrams} g`);
  const details = await output.textContent();
  await page.locator("#vplot .plot-zoom").getByRole("button", { name: "Add to compare" }).click();
  await expect(page.locator("#vplot").getByRole("button", { name: /^Remove / })).toHaveText(`× ${details}`);
});

for (const path of LISTS) {
  test(`without scripts the picture and its key on ${path} share their colours in each theme`, async ({
    browser,
    baseURL,
  }) => {
    for (const colorScheme of ["light", "dark"] as const) {
      const page = await browser.newPage({ ...(baseURL && { baseURL }), javaScriptEnabled: false, colorScheme });
      await page.goto(`${path}#map`);
      await expect(page.locator("#vplot select")).toBeHidden();
      const picture = page.locator("#vplot img");
      const filter = await picture.evaluate((img) => getComputedStyle(img).filter);
      expect(filter === "none").toBe(colorScheme === "light");
      const still = await (await page.request.get((await picture.getAttribute("src")) ?? "")).text();
      expect(still).not.toMatch(/filter|prefers-color-scheme/);
      const keys = await page.locator("#vplot small span:visible").evaluateAll((spans) =>
        spans.map((span) => {
          const swatch = getComputedStyle(span, "::before");
          const hex = (swatch.color.match(/\d+/g) ?? []).map((n) => Number(n).toString(16).padStart(2, "0")).join("");
          return { filter: swatch.filter, colour: `#${hex}` };
        }),
      );
      // A list of one fabric has no fabric colours to explain.
      if (path === "/backpacks/uhmwpe") expect(keys).toEqual([]);
      // The totes may all be in one fabric, which the key still names.
      else expect(keys.length).toBeGreaterThan(path === "/totes" ? 0 : 1);
      for (const key of keys) {
        expect(key.filter).toBe(filter);
        expect(still).toContain(key.colour);
      }
      await page.close();
    }
  });
  test(`the whole wide drawing on ${path} fits on paper above the key`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 844 });
    await gotoReady(page, `${path}#map`);
    await page.locator("#vplot [data-point]").first().waitFor();
    await expect(page.locator("#vplot svg.chart")).toHaveAttribute("viewBox", /^0 0 [1-9]\d+ [1-9]\d+$/);
    await page.emulateMedia({ media: "print" });
    await page.setViewportSize({ width: 720, height: 1050 });
    const overflow = await page.locator("#vplot svg.chart").evaluate((svg) => {
      const r = svg.getBoundingClientRect();
      const bottom = svg.closest(".chart-wrap")?.nextElementSibling?.getBoundingClientRect().top ?? 0;
      return [...svg.querySelectorAll("text,.build-dot,.range-bar")].filter((e) => {
        const b = e.getBoundingClientRect();
        return b.left < r.left || b.right > r.right || b.top < r.top || b.bottom > Math.min(bottom, r.bottom) + 1;
      }).length;
    });
    expect(overflow).toBe(0);
  });
}

for (const [path, width] of LISTS.flatMap((path) => [320, 390, 430, 600].map((width) => [path, width] as const))) {
  test(`no neighbouring guide crosses a density caption on ${path} at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await gotoReady(page, `${path}#map`);
    const svg = page.locator("#vplot svg.chart");
    for (const unit of ["g/L", "L/lb"] as const) {
      const rates = guides(path, unit);
      if (unit === "L/lb") await page.locator('[data-units-set="imperial"]').click();
      await expect(svg.locator("text").filter({ hasText: unit })).toHaveCount(rates.length);
      await expect(svg.locator(".ray")).toHaveCount(rates.length);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      const collisions = await svg.evaluate((root, unit) => {
        const labels = [...root.querySelectorAll("text")].filter((t) => t.textContent?.includes(unit));
        const paths = [...root.querySelectorAll<SVGPathElement>(".ray")];
        return labels.flatMap((label, i) => {
          const { x, y, width, height } = label.getBBox();
          return paths.flatMap((path, j) => {
            if (i === j) return [];
            return (path.getAttribute("d") ?? "")
              .split(" M")
              .map((part) => part.replace(/^M/, ""))
              .flatMap((part) => {
                const [x1, y1, x2, y2] = part.split(/[ L]/).map(Number);
                if (x1 === undefined || y1 === undefined || x2 === undefined || y2 === undefined)
                  throw Error("missing guide");
                const at = (px: number) => y1 + ((y2 - y1) * (px - x1)) / (x2 - x1);
                return x < x2 && x + width > x1 && at(Math.max(x, x1)) > y && at(Math.min(x + width, x2)) < y + height
                  ? [`${label.textContent} crossed by ${labels[j]?.textContent}`]
                  : [];
              });
          });
        });
      }, unit);
      expect.soft(collisions).toEqual([]);
    }
  });
}

test("filtered phone names stay inside the drawing with a wider fallback font", async ({ page }) => {
  await page.route("**/*.woff2", (route) => route.abort());
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoReady(page, "/backpacks?volume=20-24#map");
  const svg = page.locator("#vplot svg.chart");
  await svg.locator("[data-dim]").first().waitFor();
  // Exercise wider glyph advances on machines with a narrower system face too.
  await svg.evaluate((el) => {
    el.style.fontFamily = "Verdana, system-ui";
    el.style.letterSpacing = "1px";
  });
  await page.locator('[data-units-set="imperial"]').click();
  await expect(svg.locator("text").filter({ hasText: "L/lb" })).toHaveCount(guides("/backpacks", "L/lb").length);
  await page.locator('[data-units-set="metric"]').click();
  await expect(svg.locator("text").filter({ hasText: "g/L" })).toHaveCount(guides("/backpacks", "g/L").length);
  const outside = await svg.evaluate((el) => {
    const plot = el.querySelector<SVGRectElement>("clipPath rect")?.getBBox();
    if (!plot) throw Error("missing plot");
    return [...el.querySelectorAll<SVGTextElement>("[data-point] text")]
      .filter((label) => {
        const r = DOMRect.fromRect(label.getBBox());
        return r.left < plot.x || r.right > plot.x + plot.width;
      })
      .map((t) => t.textContent);
  });
  expect(outside).toEqual([]);
});

test("the fabric key wraps with doubled text on phones", async ({ page }) => {
  await gotoReady(page, "/backpacks#map");
  await page.locator("#vplot [data-point]").first().waitFor();
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  for (const width of [320, 390, 410, 430]) {
    await page.setViewportSize({ width, height: 844 });
    const keys = page.locator("#vplot small span:visible");
    const edges = await keys.evaluateAll((items) => items.map((el) => el.getBoundingClientRect().right));
    expect(edges.length).toBeGreaterThan(1);
    expect(Math.max(...edges)).toBeLessThanOrEqual(width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});
