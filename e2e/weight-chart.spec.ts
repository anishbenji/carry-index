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
      for (let tries = 0; tries < total; tries++) {
        await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
        if ((await pick.inputValue()) === String(i)) break;
      }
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
