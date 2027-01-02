import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import type { WeightChart } from "../packages/schema/src/weight-chart.ts";
import { hasVolume, listedBags } from "./charted-bags.ts";
import { gotoReady, watch } from "./ready.ts";

const LISTS = ["/backpacks", "/totes", "/duffels"];

/** The bags on `path` that change size, each with the words for its volumes. */
const changing = (path: string) =>
  listedBags(path)
    .filter(hasVolume)
    .flatMap(({ slug, builds }) => {
      const build = builds.find((b) => b.expandsTo ?? b.compressesTo);
      if (!build) return [];
      const { capacityLitres, compressesTo, expandsTo } = build;
      const words = [
        `${capacityLitres}\u202fL`,
        ...(compressesTo ? [`compresses to ${compressesTo.litres}\u202fL`] : []),
        ...(expandsTo ? [`expands to ${expandsTo.litres}\u202fL`] : []),
      ];
      const volumes = [capacityLitres ?? 0, compressesTo?.litres, expandsTo?.litres].filter((v) => v !== undefined);
      return [{ slug, words: words.join(", "), marks: words.length, volumes }];
    });

/** The parts each of `bags` has its level bar in: two where the chart's break lies under it. */
async function parts(page: Page, bags: ReturnType<typeof changing>) {
  const json = (await page.locator("#vplot").getAttribute("data-json")) ?? "missing data";
  const { scale }: WeightChart = await (await page.request.get(json)).json();
  const crosses = (volumes: number[]) =>
    scale.skip > 0 && Math.min(...volumes) <= scale.from && Math.max(...volumes) >= scale.to;
  return bags.map(({ slug, volumes }) => ({ slug, bars: crosses(volumes) ? 2 : 1 }));
}

/** Whether a bar is level: an upright one is 3.3 px wide, and shorter than that across two close weights. */
const UPRIGHT = 3.3;

/** Each bag's level bars. */
const levelBars = (page: Page) =>
  page.locator("#vplot svg.chart [data-m]").evaluateAll(
    (groups, upright) =>
      groups.flatMap((group) => {
        const level = [...group.querySelectorAll(".range-bar")].filter(
          (bar) => Number(bar.getAttribute("width")) > upright,
        );
        return level.length ? [{ slug: group.getAttribute("data-m"), bars: level.length }] : [];
      }),
    UPRIGHT,
  );

const inOrder = <T extends { slug: string | null }>(rows: T[]) =>
  rows.sort((a, b) => String(a.slug).localeCompare(String(b.slug)));

for (const [path, width] of LISTS.flatMap((path) => [390, 1280].map((width) => [path, width] as const)))
  test(`each bag on ${path} that changes size has one level bar, in two parts across a break, picked by a tap, at ${width}`, async ({
    browser,
    baseURL,
  }) => {
    const page = await browser.newPage({ baseURL: baseURL ?? "", hasTouch: true, viewport: { width, height: 844 } });
    const errors = await watch(page);
    await gotoReady(page, `${path}#map`);
    await page.locator("#vplot").scrollIntoViewIfNeeded();
    await page.locator("#vplot [data-point]").first().waitFor();
    const bags = changing(path);
    expect(bags.length).toBeGreaterThan(0);
    expect(inOrder(await levelBars(page))).toEqual(inOrder(await parts(page, bags)));

    const pick = page.locator("#vplot select");
    for (const { slug, words, marks } of bags) {
      const group = page.locator(`#vplot [data-m="${slug}"]`);
      const id = (await group.getAttribute("data-point")) ?? "";
      expect(await group.locator(".build-dot").count()).toBeGreaterThanOrEqual(marks);
      // The bar's middle, then its right end, where the largest volume has its mark unless the graph ends first.
      for (const part of [0.5, 1]) {
        await pick.selectOption("-1");
        const point = async () => {
          const bar = group.locator(".range-bar").last();
          await bar.evaluate((e) => e.scrollIntoView({ block: "center", inline: "nearest" }));
          return bar.evaluate((e, part) => {
            const r = e.getBoundingClientRect();
            const edge = e.closest("svg")?.getBoundingClientRect().right ?? 0;
            return { x: Math.min(r.left + r.width * part, edge - 24), y: r.top + r.height / 2 };
          }, part);
        };
        const { x, y } = await point();
        // Taps in one place take turns through the bags that share it.
        await expect(async () => {
          await page.touchscreen.tap(x, y);
          await expect(pick).toHaveValue(id, { timeout: 100 });
        }).toPass({ intervals: [350], timeout: 8000 });
      }
      await expect(page.locator("#vplot .hot")).toHaveAttribute("data-m", slug);
      await expect(page.locator("#vplot output")).toContainText(words);
    }
    expect(errors).toEqual([]);
    await page.close();
  });

for (const path of LISTS) {
  test(`without scripts the picture on ${path} has the level bars and the key names them`, async ({
    browser,
    baseURL,
  }) => {
    const page = await browser.newPage({ ...(baseURL && { baseURL }), javaScriptEnabled: false });
    await page.goto(`${path}#map`);
    const src = (await page.locator("#vplot img").getAttribute("src")) ?? "";
    const still = await (await page.request.get(src)).text();
    const widths = [...still.matchAll(/<rect[^>]*class="range-bar"[^>]* width="([\d.]+)"/g)].map(([, width]) =>
      Number(width),
    );
    const level = widths.filter((width) => width > UPRIGHT);
    expect(level).toHaveLength((await parts(page, changing(path))).reduce((sum, { bars }) => sum + bars, 0));
    await expect(page.locator("#vplot small")).toContainText("Level bars join the volumes of a bag that changes size.");
    await page.close();
  });

  test(`the level bars on ${path} print`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 844 });
    await gotoReady(page, `${path}#map`);
    await page.locator("#vplot [data-point]").first().waitFor();
    await page.emulateMedia({ media: "print" });
    expect(inOrder(await levelBars(page))).toEqual(inOrder(await parts(page, changing(path))));
    for (const bar of await page.locator("#vplot svg.chart .range-bar").all()) await expect(bar).toBeVisible();
    await expect(page.locator("#vplot small")).toContainText("Level bars join the volumes of a bag that changes size.");
  });
}

test("choosing a bag that changes size on a zoomed chart brings its main mark into view", async ({ page }) => {
  await gotoReady(page, "/backpacks#map");
  await page.locator("#vplot").scrollIntoViewIfNeeded();
  const svg = page.locator("#vplot svg.chart");
  await svg.locator("[data-point]").first().waitFor();
  const zoomIn = page.locator("#vplot").getByRole("button", { name: "Zoom in" });
  const bags = changing("/backpacks");
  const ids = new Map<string, string>();
  for (const { slug } of bags)
    ids.set(slug, (await svg.locator(`[data-m="${slug}"]`).getAttribute("data-point")) ?? "missing bag");
  await expect(async () => {
    if ((await zoomIn.getAttribute("aria-disabled")) !== "true") await zoomIn.click();
    await expect(zoomIn).toHaveAttribute("aria-disabled", "true", { timeout: 100 });
  }).toPass();
  for (const { slug } of bags) {
    await page.locator("#vplot select").selectOption(ids.get(slug) ?? "");
    await expect(svg.locator(".hot")).toHaveAttribute("data-m", slug);
    await expect(svg).toHaveAttribute("aria-busy", "false");
    // Polled: the chart glides to the bag. The plot starts 43 px in, after the weights.
    await expect
      .poll(
        () =>
          svg.evaluate((chart) => {
            // The main mark is drawn last: a circle, or an ultralight bag's square.
            const mark = [...chart.querySelectorAll<SVGGraphicsElement>(".hot .build-dot")].at(-1)?.getBBox();
            const at = mark ? mark.x + mark.width / 2 : 0;
            return at > 43 && at < chart.clientWidth;
          }),
        { message: slug },
      )
      .toBe(true);
  }
});
