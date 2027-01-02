import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { FABRIC_PAGES } from "../packages/deploy/src/fabric-pages.ts";
import type { WeightChart } from "../packages/schema/src/weight-chart.ts";
import { gotoReady, watch } from "./ready.ts";

const LISTS = [
  "/backpacks",
  ...FABRIC_PAGES.map(({ id }) => `/backpacks/${id}`),
  "/slings",
  "/pouches",
  "/totes",
  "/duffels",
  "/messengers",
];
const WIDTHS = [320, 390, 1440];
const PLACING = /\/assets\/names-[\w-]{8}\.js$/;

/** Opens the chart on `path`, and waits until it has drawn and named its bags. */
async function openChart(page: Page, path: string, width: number) {
  await page.setViewportSize({ width, height: 844 });
  await gotoReady(page, `${path}#map`);
  const plot = page.locator("#vplot");
  const json = (await plot.getAttribute("data-json")) ?? "missing data";
  const { scale, models }: WeightChart = await (await page.request.get(json)).json();
  await plot.scrollIntoViewIfNeeded();
  const svg = plot.locator("svg.chart");
  await svg.locator("[data-point]").first().waitFor();
  await expect(svg).toHaveAttribute("aria-busy", "false");
  return { plot, svg, scale, models };
}

for (const path of LISTS)
  test(`the chart on ${path} shows every volume, and its break crosses nothing and is described`, async ({ page }) => {
    const errors = await watch(page);
    for (const width of WIDTHS) {
      const { plot, svg, scale, models } = await openChart(page, path, width);
      const { from, to, skip } = scale;
      const at = `${path} at ${width} px`;
      const drawn = await svg.evaluate((el) => {
        const box = (e: Element) => {
          const { left, right, top, bottom } = e.getBoundingClientRect();
          return { left, right, top, bottom };
        };
        const strip = [...el.querySelectorAll("rect")].find((r) => r.getAttribute("opacity") === "0.05");
        return {
          chart: box(el),
          strip: strip && box(strip),
          marks: [...el.querySelectorAll(".build-dot")].map((e) => ({
            ...box(e),
            bag: Number(e.closest<SVGElement>("[data-point]")?.dataset.point),
          })),
          bars: [...el.querySelectorAll(".range-bar")].map(box),
          slashes: [...el.querySelectorAll("path")].filter((p) => p.getAttribute("d")?.endsWith("l5 -12m0 12l5 -12"))
            .length,
          caption: [...el.querySelectorAll("text")].filter((t) => t.textContent?.endsWith(" omitted")).map(box),
          names: [...el.querySelectorAll("[data-point] text, .leader")].map(box),
        };
      });
      // Every version and every volume a bag changes to has its mark at its own place, and all are on the chart.
      const { x0, dx, low, dy } = scale;
      const { left, top, right, bottom } = drawn.chart;
      const [L, T] = [left + 43, top + 25];
      const across = (litres: number) =>
        L + ((right - 17 - L) * (litres - x0 - (skip && litres >= to ? skip : 0))) / dx;
      const down = (grams: number) => T + (bottom - 35 - T) * (1 - (grams - low) / dy);
      const missing = models.flatMap(([slug, , , , versions, , level = 0, ...others], bag) => {
        const smallest = Math.min(...versions.map(([litres]) => litres));
        const marks = drawn.marks.filter((mark) => mark.bag === bag);
        return [
          ...versions.map(([litres, grams]) => [litres, grams] as const),
          ...others.map((l) => [l, level] as const),
        ]
          .filter(([litres, grams]) => {
            // Bags of one volume stand side by side about it, less than half a litre each way.
            const near = 1 + (litres === smallest ? across(x0 + 0.4) - L : 0);
            return !marks.some(
              (m) =>
                Math.abs((m.left + m.right) / 2 - across(litres)) <= near &&
                Math.abs((m.top + m.bottom) / 2 - down(grams)) <= 1,
            );
          })
          .map(([litres, grams]) => `${slug} at ${litres} L, ${grams} g`);
      });
      expect(missing, `${at}: no mark`).toEqual([]);
      for (const { left, right } of drawn.marks) {
        expect(left, at).toBeGreaterThan(drawn.chart.left);
        expect(right, at).toBeLessThan(drawn.chart.right);
      }
      const described = `The litre axis is broken and leaves out ${from} to ${to} L.`;
      const name = (await plot.getByRole("img").getAttribute("aria-label")) ?? "";
      await expect(plot.getByRole("img")).toHaveAccessibleName(name);
      if (!skip) {
        expect([drawn.strip, drawn.slashes], at).toEqual([undefined, 0]);
        expect(name, at).not.toContain("broken");
        continue;
      }
      expect(name, at).toContain(described);
      const { strip } = drawn;
      if (!strip) throw Error(`${at} has no strip`);
      // Half a pixel for the outline of a mark or a bar that ends at the strip.
      for (const { left, right } of [...drawn.marks, ...drawn.bars])
        expect(right <= strip.left + 0.75 || left >= strip.right - 0.75, `${at}: a mark or bar is on the break`).toBe(
          true,
        );
      const crossing = models.filter(([, , , , versions, , , ...others]) => {
        const volumes = [...versions.map(([litres]) => litres), ...others];
        return others.length && Math.min(...volumes) <= from && Math.max(...volumes) >= to;
      });
      // One pair of slashes on the axis, and one in each bar the break interrupts.
      expect(drawn.slashes, at).toBe(1 + crossing.length);
      expect(drawn.caption.length, at).toBeLessThanOrEqual(1);
      for (const caption of drawn.caption) {
        expect(caption.left, at).toBeGreaterThanOrEqual(strip.left - 2);
        expect(caption.right, at).toBeLessThanOrEqual(strip.right + 2);
        for (const n of drawn.names)
          expect(
            n.right <= caption.left || n.left >= caption.right || n.bottom <= caption.top || n.top >= caption.bottom,
            `${at}: a name or its pointer is on the break's words`,
          ).toBe(true);
      }
    }
    expect(errors).toEqual([]);
  });

test("the picture a page opens with says what the axis leaves out too", async ({ browser, baseURL }) => {
  const page = await browser.newPage({ ...(baseURL && { baseURL }), javaScriptEnabled: false });
  let broken = 0;
  for (const path of LISTS) {
    await page.goto(path);
    const plot = page.locator("#vplot");
    const json = (await plot.getAttribute("data-json")) ?? "missing data";
    const { scale }: WeightChart = await (await page.request.get(json)).json();
    const alt = (await plot.locator("picture img").getAttribute("alt")) ?? "";
    expect(alt.includes(`leaves out ${scale.from} to ${scale.to} L.`), `${path}: ${alt}`).toBe(scale.skip > 0);
    if (scale.skip) broken++;
  }
  expect(broken).toBeGreaterThan(0);
  await page.close();
});

// Safari on a sharp screen lays the chart out a pixel narrower than the saved views, as a 389 px screen does here.
for (const use of ["zoom", "filter"] as const)
  for (const width of [389, 390, 1440])
    test(`the chart at ${width} opens with its names in place, and fetches the code that places more at the first ${use}`, async ({
      page,
    }) => {
      const fetched: string[] = [];
      page.on("request", (request) => PLACING.test(request.url()) && fetched.push(request.url()));
      const { plot, svg } = await openChart(page, "/backpacks", width);
      const names = svg.locator("[data-point] text");
      // WebKit's own sharp screen takes a second pixel off.
      test.skip(width === 389 && (await svg.evaluate((el) => el.clientWidth)) !== 347, "not one pixel narrower here");
      expect(await names.count()).toBeGreaterThan(10);
      expect(fetched).toEqual([]);
      const before = await svg.innerHTML();
      if (use === "zoom") await plot.getByRole("button", { name: "Zoom in" }).click();
      else {
        // Opening the filters is enough, so the first choice finds it there.
        await page.locator("[data-facets-open]").click();
        await expect.poll(() => fetched.length).toBe(1);
        await page.locator('[data-volume="20-24"]').click();
      }
      await expect.poll(() => fetched.length).toBe(1);
      await expect.poll(() => svg.innerHTML()).not.toBe(before);
      await expect(svg).toHaveAttribute("aria-busy", "false");
      await expect.poll(() => names.count()).toBeGreaterThan(0);
    });

for (const width of [390, 1440])
  test(`on a slow connection the chart at ${width} shows the first filter before the code that places names is here`, async ({
    page,
  }) => {
    const arrive = await holdNames(page);
    const { svg } = await openChart(page, "/backpacks", width);
    await page.locator("[data-facets-open]").click();
    await page.locator('[data-volume="20-24"]').click();
    await expect(svg.locator("[data-dim]").first()).toBeAttached({ timeout: 3000 });
    // The bags that are left keep the names they had, and the others lose theirs.
    expect(await svg.locator("[data-point]:not([data-dim]) text").count()).toBeGreaterThan(0);
    await expect(svg.locator("[data-dim] text")).toHaveCount(0);
    await expect(svg).toHaveAttribute("aria-busy", "true");
    const waiting = await svg.innerHTML();
    arrive();
    await expect(svg).toHaveAttribute("aria-busy", "false");
    expect(await svg.innerHTML()).not.toBe(waiting);
    await expect(svg.locator("[data-dim] text")).toHaveCount(0);
  });

test("without the code that places names the chart still draws, and asks again at the next view", async ({ page }) => {
  let refused = 0;
  await page.route(PLACING, (route) => {
    refused++;
    return route.fulfill({ status: 404 });
  });
  const { plot, svg } = await openChart(page, "/backpacks", 320);
  expect(refused).toBeGreaterThan(0);
  await expect(svg.locator("[data-point] text")).toHaveCount(0);
  expect(await svg.locator("[data-point]").count()).toBeGreaterThan(10);
  await page.unroute(PLACING);
  await plot.getByRole("button", { name: "Zoom in" }).click();
  await expect.poll(() => svg.locator("[data-point] text").count()).toBeGreaterThan(0);
});

/** Holds back the code that places names, as a slow connection does. */
async function holdNames(page: Page) {
  let arrive = () => {};
  const slow = new Promise<void>((resolve) => {
    arrive = resolve;
  });
  await page.route(PLACING, async (route) => {
    await slow;
    await route.continue();
  });
  return arrive;
}

/** Each name that stands on another bag's mark, or on another name. */
const covering = (svg: Locator) =>
  svg.evaluate((el) => {
    const parts = (selector: string) =>
      [...el.querySelectorAll(`[data-point]:not([data-dim]) ${selector}`)].map((e) => {
        const { left, right, top, bottom } = e.getBoundingClientRect();
        const bag = e.closest<SVGElement>("[data-point]")?.dataset.m;
        return { bag, left, right, top, bottom, x: (left + right) / 2, y: (top + bottom) / 2 };
      });
    const names = parts("text");
    return names.flatMap((a) => [
      ...parts(".build-dot")
        .filter((b) => b.bag !== a.bag && b.x > a.left && b.x < a.right && b.y > a.top && b.y < a.bottom)
        .map((b) => `${a.bag} on the mark of ${b.bag}`),
      // A line of text has a little room above and below its letters.
      ...names
        .filter((b) => b.bag !== a.bag && b.x > a.left && b.x < a.right && b.top + 4 < a.bottom && b.bottom - 4 > a.top)
        .map((b) => `${a.bag} on the name of ${b.bag}`),
    ]);
  });

for (const path of ["/slings", "/backpacks"])
  for (const width of [390, 1440])
    test(`on a slow connection no name on ${path} at ${width} covers another bag after the first zoom`, async ({
      page,
    }) => {
      const arrive = await holdNames(page);
      const { plot, svg } = await openChart(page, path, width);
      for (const control of ["Zoom in", "Zoom in", "Zoom out"]) {
        await plot.getByRole("button", { name: control }).click();
        // Names move with their bags while the view does, and are looked at again once it stops.
        await expect.poll(() => covering(svg)).toEqual([]);
        expect(await svg.locator("[data-point] text").count()).toBeGreaterThan(0);
      }
      await expect(svg).toHaveAttribute("aria-busy", "true");
      arrive();
      await expect(svg).toHaveAttribute("aria-busy", "false");
      expect(await covering(svg)).toEqual([]);
    });

test("on a slow connection a comparison names the picked bags alone", async ({ page }) => {
  const arrive = await holdNames(page);
  const { plot, svg, models } = await openChart(page, "/backpacks", 1440);
  const named = () =>
    svg.locator("[data-point]:has(text)").evaluateAll((all) => all.map((e) => (e as SVGElement).dataset.m));
  const slug = (await named())[0] ?? "";
  await plot.getByRole("combobox").selectOption(String(models.findIndex(([of]) => of === slug)));
  await plot.getByRole("button", { name: "Add to compare" }).click();
  await expect.poll(named).toEqual([slug]);
  await expect(svg).toHaveAttribute("aria-busy", "true");
  arrive();
  await expect(svg).toHaveAttribute("aria-busy", "false");
  expect(await named()).toEqual([slug]);
});

test("a click in the space a break leaves in a bar picks nothing, and one on its slashes or its ends picks the bag", async ({
  page,
}) => {
  let found = false;
  for (const path of LISTS) {
    const { plot, svg, scale, models } = await openChart(page, path, 1440);
    const { from, to, skip } = scale;
    const bag = models.findIndex(
      ([, , , , [[litres] = [0]], , , ...others]) => litres <= from && Math.max(...others) >= to,
    );
    if (!skip || bag < 0) continue;
    found = true;
    const point = svg.locator(`[data-point="${bag}"]`);
    const ends = () =>
      point.locator(".range-bar").evaluateAll((all) =>
        all.map((e) => {
          const { left, right, top, bottom } = e.getBoundingClientRect();
          return { left, right, y: (top + bottom) / 2 };
        }),
      );
    const space = async () => {
      const [first, second] = await ends();
      if (!first || !second) throw Error(`${path}: the bar is not in two`);
      return { left: first.right, right: second.left, mid: (first.right + second.left) / 2, y: first.y };
    };
    await svg.scrollIntoViewIfNeeded();
    await expect(async () => {
      const { left, right, mid, y } = await space();
      if (right - left < 70) {
        await page.mouse.move(mid, y);
        await page.keyboard.down("Control");
        await page.mouse.wheel(0, -60);
        await page.keyboard.up("Control");
      }
      expect(right - left).toBeGreaterThanOrEqual(70);
    }).toPass();
    await expect(svg).toHaveAttribute("aria-busy", "false");
    const pick = plot.getByRole("combobox");
    const { left, right, mid, y } = await space();
    for (const [where, x, chosen] of [
      ["before the slashes", (left + mid) / 2, "-1"],
      ["past the slashes", (right + mid) / 2, "-1"],
      ["on a slash", mid - 2.5, String(bag)],
      ["on the end of the first part", left - 2, String(bag)],
      ["on the start of the second", right + 2, String(bag)],
    ] as const) {
      await page.keyboard.press("Escape");
      await expect(pick).toHaveValue("-1");
      await page.mouse.click(x, y);
      await expect(pick, where).toHaveValue(chosen);
    }
    break;
  }
  expect(found, "no chart has a break under a bar").toBe(true);
});
