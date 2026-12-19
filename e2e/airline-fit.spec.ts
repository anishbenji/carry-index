import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { gotoReady, watch } from "./ready.ts";

const path = "/bags/ctactical-ct21-plus";
for (const width of [320, 390, 1440]) {
  test(`airline fit reserves its height and opens under the served CSP at ${width}`, async ({ page }) => {
    const problems = await watch(page);
    await page.setViewportSize({ width, height: 900 });
    const gate = Promise.withResolvers<void>();
    await page.route("**/assets/summary-*.json", async (route) => {
      await gate.promise;
      await route.continue();
    });
    const early: string[] = [];
    page.on("request", (r) => {
      if (/\/assets\/(rules-|airlines-)/.test(r.url())) early.push(r.url());
    });
    const response = await gotoReady(page, path);
    expect(response?.headers()["content-security-policy"]).toBeTruthy();
    const bars = page.locator(".af"),
      summary = page.locator("#fit summary");
    await summary.scrollIntoViewIfNeeded();
    const top = () => summary.evaluate((e) => e.getBoundingClientRect().top + scrollY);
    const before = await top();
    gate.resolve();
    await expect(bars.locator("canvas")).toHaveCount(4);
    expect(await top()).toBe(before);
    const axe = async () =>
      expect((await new AxeBuilder({ page }).include(".af").include("#fit").analyze()).violations).toEqual([]);
    await axe();
    expect(early).toEqual([]);
    await summary.press("Enter");
    await expect(page.locator("#fit output")).toContainText("10 of 198 airlines");
    await axe();
    await page.getByRole("button", { name: "Show 10 more" }).click();
    await expect(page.locator("#fit tbody tr")).toHaveCount(20);
    await page.getByRole("button", { name: "Checked only" }).click();
    await expect(page.locator("#fit output")).toContainText("10 of 191 airlines");
    await page.locator("#fit").getByRole("button", { name: "Clear" }).click();
    const search = page.getByRole("searchbox", { name: "Find an airline" });
    await search.fill("RwandAir");
    await search.press("Enter");
    await expect(page.locator("#fit tbody td b")).toHaveText(["Being checked", "Being checked"]);
    expect(problems).toEqual([]);
  });
}
