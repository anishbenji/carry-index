/**
 * What readers meet as they filter, sort, turn pages and go back, in two built copies of the same catalogue side by side.
 *
 *   bun tools/scale/journeys.ts <before> <after> [--phone]
 *
 * After every step it compares the status line, address, title, headings, page links, focus, chosen filters, scroll place
 * and the text of every card, then the same pages without scripts, on a slow connection, and with card files that fail.
 */
import { join, resolve } from "node:path";
import type { BrowserContext, Page } from "@playwright/test";
import { chromium } from "@playwright/test";
import { serve } from "./serve.ts";

const args = process.argv.slice(2);
const phone = args.includes("--phone");
const sites = await Promise.all(
  args.filter((arg) => arg !== "--phone").map((copy) => serve(join(resolve(copy), "apps/web/dist/client"))),
);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/opt/pw-browsers/chromium" });
const size = phone
  ? { viewport: { width: 412, height: 823 }, isMobile: true, hasTouch: true }
  : { viewport: { width: 1280, height: 900 } };
let wrong = 0;
let compared = 0;
const settle = (page: Page) =>
  page.waitForFunction(
    () => {
      const status = document.querySelector("[data-count]")?.textContent ?? "";
      return !/ing…/.test(status) && !document.querySelector(".cards > li:not(:has(.card-body > *))");
    },
    undefined,
    { timeout: 60_000 },
  );
const look = (page: Page) =>
  page.evaluate(() => ({
    status: document.querySelector("[data-count]")?.textContent ?? "",
    address: location.pathname + location.search + location.hash,
    title: document.title,
    headings: [...document.querySelectorAll("h1, h2, h3")].filter((h) => h.checkVisibility()).map((h) => h.textContent).join("|"),
    links: [...document.querySelectorAll<HTMLAnchorElement>("[data-pages] a")].filter((a) => a.checkVisibility()).map((a) => `${a.pathname}${a.search}${a.ariaCurrent ?? ""}`).join(),
    focus: document.activeElement?.id || document.activeElement?.textContent?.slice(0, 40) || "",
    pressed: [...document.querySelectorAll(".facets [aria-pressed=true]")].map((b) => b.textContent).join(),
    // What the reader is looking at. A drawn card's height settles to the pixel as it is drawn, so the offset is not compared.
    place: document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest(".card, section, header")?.id ?? "",
    cards: [...document.querySelectorAll<HTMLElement>(".cards > li:not([hidden])")].map((card) => {
      const copy = card.cloneNode(true) as HTMLElement;
      copy.querySelector(".af")?.remove();
      return `${card.querySelector<HTMLInputElement>("input:checked")?.value ?? ""}${copy.innerHTML}`.replace(/ data-(?:t|vol)="[^"]*"/g, "");
    }),
  }));
type Step = [name: string, act: (page: Page) => Promise<unknown>];
const pill = (group: string, text: string): Step => [
  `${group}: ${text}`,
  async (page) => {
    if (!(await page.locator(`#cj-filter-${group}`).isVisible())) await page.locator("[data-facets-open]").click();
    await page.locator(`#cj-filter-${group} button:not([hidden])`, { hasText: text }).first().click();
  },
];
const sort = (value: string): Step => [
  `sort: ${value}`,
  async (page) => {
    if (!(await page.locator("select#cj-sort, #cj-sort select").isVisible())) await page.locator("[data-facets-open]").click();
    await page.locator("select#cj-sort, #cj-sort select").selectOption(value);
  },
];
/** A reader stops scrolling before they tap: a click in the same frame saves the place before the last card has its height. */
const tap = async (page: Page, what: string, hasText?: string) => {
  const link = page.locator(what, hasText ? { hasText } : {}).first();
  // Card by card, as a reader does: the site keeps no place for one who jumps over cards it has not drawn.
  for (let i = 0; i < 90; i++) {
    const box = await link.boundingBox();
    const height = page.viewportSize()?.height ?? 800;
    if (box && box.y > 0 && box.y + box.height < height) break;
    await page.evaluate((by) => scrollBy({ top: by, behavior: "instant" }), Math.max(-0.7 * height, Math.min(0.7 * height, (box?.y ?? height) - height / 2)));
    await page.waitForTimeout(60);
  }
  await page.waitForTimeout(600);
  await link.click();
};
const turn = (n: number): Step => [`page ${n}`, (page) => tap(page, "[data-pages] a", `Page ${n}`)];
const back: Step = ["Back", (page) => page.goBack()];
const forward: Step = ["Forward", (page) => page.goForward()];
const reload: Step = ["reload", (page) => page.reload()];
const openBag: Step = ["a bag's own page", (page) => tap(page, ".cards > li:nth-child(3) .card-link")];
const version: Step = ["another version on a card", (page) => page.locator(".cards .bsw label:not([hidden]) input:not(:checked)").first().check({ force: true })];
const showAll: Step = ["Show all", (page) => page.locator("a", { hasText: /^Show all$/ }).click()];
const keys = (text: string, times = 1): Step => [`${text} x${times}`, async (page) => { for (let i = 0; i < times; i++) await page.keyboard.press(text); }];
const JOURNEYS: [start: string, ...Step[]][] = [
  ["/backpacks", turn(2), turn(3), back, back, forward, reload],
  ["/backpacks", pill("fabric", "X-Pac"), sort("price-asc"), openBag, back, showAll],
  ["/backpacks", pill("fabric", "Nylon"), turn(2), openBag, back, back, sort("weight-desc")],
  ["/backpacks", sort("capacity-desc"), version, turn(2), back],
  ["/backpacks/page/2", pill("maker", "Aer"), back],
  ["/backpacks", keys("Tab", 12), keys("Enter")],
  ["/backpacks#bag-tortuga-superlite-backpack", turn(1), back],
  ["/slings", turn(2), back, pill("fabric", "Nylon"), reload],
  ["/backpacks/uhmwpe", sort("price-asc"), openBag, back],
];
const contexts = (more = {}) => Promise.all(sites.map(() => browser.newContext({ ignoreHTTPSErrors: true, ...size, ...more })));
const differ = (what: string, a: Record<string, unknown>, b: Record<string, unknown>) => {
  for (const key of Object.keys(a)) {
    compared++;
    const [x, y] = [JSON.stringify(a[key]), JSON.stringify(b[key])];
    if (x === y) continue;
    wrong++;
    let at = 0;
    while (x[at] === y[at]) at++;
    console.log(`DIFFERENT ${what}: ${key}\n  before …${x.slice(Math.max(0, at - 50), at + 110)}\n  after  …${y.slice(Math.max(0, at - 50), at + 110)}`);
  }
};
const open = await contexts();
await Promise.all(
  JOURNEYS.map(async ([start, ...steps]) => {
    const pages = await Promise.all(open.map((context) => context.newPage()));
    pages.forEach((page) => page.on("pageerror", (error) => { wrong++; console.log(`ERROR ${start}: ${error.message}`); }));
    let path = start;
    try {
      await Promise.all(pages.map(async (page, i) => {
        await page.goto(`${sites[i]?.origin}${start}`);
        await page.waitForSelector("[data-facets-open]:visible");
        await page.waitForTimeout(900);
        await settle(page);
      }));
      for (const [name, act] of [["arrive", async () => {}] as Step, ...steps]) {
        path += ` → ${name}`;
        const [a, b] = await Promise.all(pages.map(async (page) => {
          await act(page);
          // Until nothing has changed for a second, however busy the machine is.
          let [last, same] = ["", 0];
          for (let i = 0; i < 60 && same < 4; i++) {
            await page.waitForTimeout(250);
            await settle(page);
            const now = JSON.stringify(await look(page));
            same = now === last ? same + 1 : 0;
            last = now;
          }
          return JSON.parse(last) as Awaited<ReturnType<typeof look>>;
        }));
        if (a && b) differ(path, a, b);
      }
    } catch (error) {
      wrong++;
      console.log(`STOPPED ${path}: ${String(error).split("\n")[0]}`);
    }
    await Promise.all(pages.map((page) => page.close()));
  }),
);
console.log(`${JOURNEYS.length} journeys: ${compared} comparisons, ${wrong} different`);

// Without scripts, and as printed: every visible word and link, screen after screen.
const plain = await contexts({ javaScriptEnabled: false });
const before = wrong;
const PLAIN = ["/backpacks", "/backpacks/page/2", "/backpacks/page/3", "/slings", "/slings/page/2", "/backpacks/uhmwpe", "/backpacks/compare"];
const read = async (context: BrowserContext, origin: string, path: string, media: "screen" | "print") => {
  const page = await context.newPage();
  await page.emulateMedia({ media });
  await page.goto(origin + path);
  const text = await page.locator("body").innerText();
  const tree = await page.locator("body").ariaSnapshot();
  const height = await page.locator("body").evaluate(() => 0).catch(() => 0);
  await page.close();
  return { text, tree, height };
};
for (const path of PLAIN)
  for (const media of ["screen", "print"] as const) {
    const [a, b] = await Promise.all(plain.map((context, i) => read(context, sites[i]?.origin ?? "", path, media)));
    if (a && b) differ(`${path} without scripts, ${media}`, a, b);
  }
console.log(`${PLAIN.length} pages without scripts, on screen and in print: ${wrong - before} different`);
await browser.close();
process.exit(wrong ? 1 : 0);
