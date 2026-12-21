import { expect, test } from "@playwright/test";
import { gotoReady, listCount, watch } from "./ready.ts";

for (const width of [390, 1280])
  test(`every backpack is identifiable by touch and keyboard at ${width}`, async ({ browser, request, baseURL }) => {
    const page = await browser.newPage({ baseURL: baseURL ?? "", hasTouch: true, viewport: { width, height: 844 } });
    const errors = await watch(page);
    await gotoReady(page, "/backpacks#map");
    await page.locator("#vplot").scrollIntoViewIfNeeded();
    const pick = page.locator("#vplot select");
    const total = await listCount(request, "/backpacks");
    await expect(pick.locator("option")).toHaveCount(total + 1);
    await pick.focus();
    await pick.press("Home");
    for (let n = 1; n <= total; n++) {
      await pick.press("ArrowDown");
      const option = pick.locator("option").nth(n);
      const id = await option.getAttribute("value");
      await expect(page.locator("#vplot .hot")).toHaveAttribute("data-point", id ?? "");
      await expect(page.locator("#vplot output")).toContainText((await option.textContent()) ?? "missing option");
    }
    await pick.press("Home");
    for (let i = 0; i < total; i++) {
      const mark = page.locator(`#vplot [data-point="${i}"] .build-dot`).last();
      await mark.evaluate((e) => e.scrollIntoView({ block: "center" }));
      const box = await mark.boundingBox();
      if (!box) throw Error("missing dot");
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      if (!(await page.locator(`#vplot [data-point="${i}"] text`).count()))
        await expect(page.locator("#vplot strong")).toBeVisible();
      await expect(pick).toHaveValue(String(i));
      await expect(page.locator("#vplot output")).toContainText(
        (await pick.locator(`option[value="${i}"]`).textContent()) ?? "missing option",
      );
    }
    expect(errors).toEqual([]);
    await page.close();
  });

test("the chart retries its module and data, follows the list and keeps the selection across units", async ({
  page,
}) => {
  let scripts = 0,
    data = 0;
  await page.route("**/assets/weight-chart-*", (route) => {
    const script = new URL(route.request().url()).pathname.endsWith(".js");
    return (script ? ++scripts : ++data) === 1 ? route.abort() : route.continue();
  });
  await gotoReady(page, "/backpacks?volume=20-24");
  expect([scripts, data]).toEqual([0, 0]);
  const frame = page.locator("#vplot");
  await frame.scrollIntoViewIfNeeded();
  await expect(frame.locator("[data-dim]").first()).toBeAttached();
  expect([scripts, data]).toEqual([2, 2]);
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
    await expect
      .poll(() => page.locator("#vplot img").evaluate((el) => (el as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
    await page.locator("[data-facets-open]").click();
    await page.locator('[data-volume="20-24"]').click();
    await expect(page).toHaveURL(/volume=20-24/);
  });

for (const width of [390, 1280]) {
  test(`loading the chart at the map link causes no shift at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.addInitScript(() => {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const shift = entry as PerformanceEntry & { value: number; hadRecentInput: boolean };
          if (!shift.hadRecentInput) document.documentElement.dataset.shift = String(shift.value);
        }
      }).observe({ type: "layout-shift", buffered: true });
    });
    await gotoReady(page, "/backpacks#map");
    await page.locator("#vplot [data-point]").first().waitFor();
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(await page.locator("html").getAttribute("data-shift")).toBeNull();
  });
  test(`every density guide has a caption beyond the full range in both units at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await gotoReady(page, "/backpacks#map");
    const svg = page.locator("#vplot svg.chart");
    for (const [unit, rates] of [
      ["g/L", [95, 80, 70, 60, 50, 45, 40, 35, 30, 25, 20, 15]],
      ["L/lb", [4, 5, 6, 7, 8, 9, 10, 12, 14, 17, 21, 28]],
    ] as const) {
      if (unit === "L/lb") await page.locator('[data-units-set="imperial"]').click();
      await expect(svg.locator("text").filter({ hasText: unit })).toHaveText(rates.map((v) => `${v} ${unit}`));
      const guides = svg.locator(".ray");
      await expect(guides).toHaveCount(rates.length);
      const colours = await guides.evaluateAll((lines) => lines.map((line) => getComputedStyle(line).stroke));
      expect(new Set(colours).size).toBe(rates.length);
      await expect(svg.locator("[data-point]:has(text)")).toHaveCount(width === 390 ? 24 : 41);
    }
  });
}
test("the whole wide drawing fits on paper above the key", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 844 });
  await gotoReady(page, "/backpacks#map");
  await page.locator("#vplot [data-point]").first().waitFor();
  await expect(page.locator("#vplot svg.chart")).toHaveAttribute("viewBox", /^0 0 [1-9]\d+ [1-9]\d+$/);
  await page.emulateMedia({ media: "print" });
  await page.setViewportSize({ width: 720, height: 1050 });
  const overflow = await page.locator("#vplot svg.chart").evaluate((svg) => {
    const r = svg.getBoundingClientRect();
    const bottom = svg.parentElement?.nextElementSibling?.getBoundingClientRect().top ?? 0;
    return [...svg.querySelectorAll("text,.build-dot,.range-bar")].filter((e) => {
      const b = e.getBoundingClientRect();
      return b.left < r.left || b.right > r.right || b.top < r.top || b.bottom > Math.min(bottom, r.bottom) + 1;
    }).length;
  });
  expect(overflow).toBe(0);
});
