import { expect, test } from "@playwright/test";
import { gotoReady, listCount } from "./ready.ts";

for (const width of [390, 1280])
  test(`every backpack is identifiable by touch and keyboard at ${width}`, async ({ browser, request, baseURL }) => {
    const page = await browser.newPage({ baseURL: baseURL ?? "", hasTouch: true, viewport: { width, height: 844 } });
    await gotoReady(page, "/backpacks#map");
    const pick = page.locator("#vplot select");
    const total = await listCount(request, "/backpacks");
    await expect(pick.locator("option")).toHaveCount(total + 1);
    await pick.focus();
    await pick.press("Home");
    for (let n = 1; n <= total; n++) {
      await pick.press("ArrowDown");
      const option = pick.locator("option").nth(n);
      const id = await option.getAttribute("value");
      await expect(page.locator("#vplot .hot")).toHaveAttribute("data-i", id ?? "");
      await expect(page.locator("#vplot output")).toContainText(await option.innerText());
    }
    await pick.press("Home");
    for (let i = 0; i < total; i++) {
      const mark = page.locator(`#vplot [data-i="${i}"] .dot`).last();
      await mark.evaluate((e) => e.scrollIntoView({ block: "center" }));
      const box = await mark.boundingBox();
      if (!box) throw Error("missing dot");
      for (let tries = 0; tries < total; tries++) {
        await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
        if ((await pick.inputValue()) === String(i)) break;
      }
      await expect(pick).toHaveValue(String(i));
      await expect(page.locator("#vplot output")).toContainText(
        await pick.locator(`option[value="${i}"]`).innerText(),
      );
    }
    await page.close();
  });
