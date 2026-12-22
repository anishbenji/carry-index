/**
 * Whether Back returns a reader to the card they left from, run after run: `back.ts [--runs 6] <checkout> [<checkout> …]`
 */
import { join, resolve } from "node:path";
import type { Page } from "@playwright/test";
import { chromium } from "@playwright/test";
import { serve } from "./serve.ts";

const args = process.argv.slice(2);
const at = args.indexOf("--runs");
const runs = at < 0 ? 6 : Number(args.splice(at, 2)[1]);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/opt/pw-browsers/chromium" });
const still = async (page: Page) => {
  await page.waitForSelector("[data-facets-open]:visible");
  let [last, same] = ["", 0];
  for (let i = 0; i < 60 && same < 5; i++) {
    await page.waitForTimeout(200);
    const now = await page.evaluate(() => `${scrollY}${document.querySelector("[data-count]")?.textContent}${document.querySelectorAll(".cards .card-body").length}`);
    same = now === last ? same + 1 : 0;
    last = now;
  }
};
/** Scrolls card by card, as a reader does: the site keeps no place for one who jumps over cards it has not drawn. */
const walk = async (page: Page, what: string, hasText?: string) => {
  const link = page.locator(what, hasText ? { hasText } : {}).first();
  for (let i = 0; i < 90; i++) {
    const y = (await link.boundingBox())?.y ?? 0;
    if (y > 100 && y < 750) break;
    await page.evaluate((by) => scrollBy({ top: by, behavior: "instant" }), Math.max(-600, Math.min(600, y - 450)));
    await page.waitForTimeout(50);
  }
  await still(page);
  return link;
};
/** The card or section at the middle of the screen, and where it starts. */
const place = (page: Page) =>
  page.evaluate(() => {
    const el = document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest(".card, section");
    return { id: el?.id ?? "", top: el?.getBoundingClientRect().top ?? 0 };
  });
/** How many screens what was at the middle has moved. */
const moved = (page: Page, { id, top }: { id: string; top: number }) =>
  page.evaluate(([id, top]) => {
    const el = document.getElementById(id as string);
    return el?.getClientRects().length ? Math.abs(el.getBoundingClientRect().top - (top as number)) / innerHeight : 99;
  }, [id, top] as const);
const leave = async (page: Page, what: string, hasText?: string) => {
  const link = await walk(page, what, hasText);
  const was = await place(page);
  await link.click();
  return was;
};
const bag = async (page: Page, n: number) => {
  const was = await leave(page, `.cards > li:nth-child(${n}) .card-link`);
  await page.waitForURL(/\/bags\//);
  return was;
};
const back = async (page: Page) => {
  await page.goBack();
  await still(page);
};
const nylon = async (page: Page) => {
  await page.locator("[data-facets-open]").click();
  await page.locator("#cj-filter-fabric button", { hasText: "Nylon" }).click();
  await still(page);
};
const turn = async (page: Page) => {
  const was = await leave(page, "[data-pages] a", "Page 2");
  await still(page);
  return was;
};
const CASES: Record<string, (page: Page) => Promise<number>> = {
  "the 8th card of an untouched list": async (page) => { const was = await bag(page, 8); await back(page); return moved(page, was); },
  "the 8th card after a fabric": async (page) => { await nylon(page); const was = await bag(page, 8); await back(page); return moved(page, was); },
  "the 3rd card of page 2, turned to in place": async (page) => { await turn(page); const was = await bag(page, 3); await back(page); return moved(page, was); },
  "the 3rd card of a fabric's page 2": async (page) => { await nylon(page); await turn(page); const was = await bag(page, 3); await back(page); return moved(page, was); },
  "page 1, from page 2 in place": async (page) => { const was = await turn(page); await back(page); return moved(page, was); },
  "page 1, from a bag on page 2, twice Back": async (page) => { const was = await turn(page); await bag(page, 3); await back(page); await back(page); return moved(page, was); },
  "a fabric's page 1, from a bag on its page 2, twice Back": async (page) => { await nylon(page); const was = await turn(page); await bag(page, 3); await back(page); await back(page); return moved(page, was); },
};
const sites = await Promise.all(args.map(async (copy) => ({ copy, ...(await serve(join(resolve(copy), "apps/web/dist/client"))) })));
const only = process.env.ONLY;
for (const [name, act] of Object.entries(CASES)) {
  if (only && !name.includes(only)) continue;
  console.log(`Back to ${name}: screens moved`);
  for (const { copy, origin } of sites) {
    const off: number[] = [];
    for (let run = 0; run < runs; run++) {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, ignoreHTTPSErrors: true });
      const page = await context.newPage();
      await page.goto(`${origin}/backpacks`);
      await still(page);
      off.push(await act(page));
      await context.close();
    }
    console.log(`  ${copy}: ${off.map((value) => value.toFixed(1)).join(" ")}`);
  }
}
await browser.close();
process.exit(0);
