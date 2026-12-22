/** The airline results and the chart, before and after: the same words and the same drawing. `same-widgets.ts <before> <after>` */
import { join, resolve } from "node:path";
import { chromium } from "@playwright/test";
import { serve } from "./serve.ts";

const copies = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/opt/pw-browsers/chromium" });
const seen: Record<string, string>[] = [];
for (const copy of copies) {
  const { origin } = await serve(join(resolve(copy), "apps/web/dist/client"));
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  page.on("pageerror", (error) => console.log(`ERROR ${copy} ${error.message}`));
  const out: Record<string, string> = {};
  for (const list of ["/backpacks", "/slings", "/backpacks?fabric=x-pac&sort=price-asc"]) {
    await page.goto(origin + list);
    await page.waitForSelector("[data-facets-open]:visible");
    await page.waitForTimeout(700);
    const fits = page.locator(".cards .af");
    const texts: string[] = [];
    for (let i = 0; i < Math.min(await fits.count(), 12); i++) {
      await fits.nth(i).scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
      await page.waitForTimeout(120);
      texts.push(await fits.nth(i).evaluate((el) => `${(el as HTMLElement).hidden}${el.innerHTML}`));
    }
    out[`${list} airline results`] = texts.join("\n");
    await page.locator("#vplot").scrollIntoViewIfNeeded();
    await page.waitForSelector("#vplot:not(:has(picture))", { timeout: 15_000 });
    await page.waitForTimeout(500);
    out[`${list} chart`] = await page.evaluate(() => `${document.querySelector("#vplot svg.chart")?.innerHTML}${document.querySelector("#vplot select")?.textContent}`);
  }
  for (const bag of ["evergoods-civic-travel-bag-26l", "ula-dragonfly-30l", "alpaka-flight-pouch-pro"]) {
    await page.goto(`${origin}/bags/${bag}`);
    await page.locator("#fit").scrollIntoViewIfNeeded();
    await page.locator("#fit summary").click();
    await page.waitForSelector("#panel table tbody tr");
    const last = page.locator("[data-fit]").last();
    if (await last.count()) await last.check({ force: true });
    await page.waitForTimeout(300);
    out[`${bag} airlines`] = await page.evaluate(() => `${document.querySelector(".af")?.textContent}${document.querySelector("#panel")?.innerHTML}`);
  }
  seen.push(out);
}
const [a = {}, b = {}] = seen;
let wrong = 0;
for (const key of Object.keys(a)) {
  const same = a[key] === b[key];
  if (!same) wrong++;
  console.log(`${same ? "same" : "DIFFERENT"} ${key} (${a[key]?.length} characters)`);
}
await browser.close();
process.exit(wrong ? 1 : 0);
