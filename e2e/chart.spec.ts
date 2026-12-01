import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { gotoReady } from "./ready.ts";
import type { ColorScheme } from "./themes.ts";

/**
 * The listing's weight-against-volume chart, as built: its density rays take their colour tokens, its text stays
 * readable and its axes are the ink colour, in the system's colour scheme and under either explicit theme.
 */

const LISTING = "/uhmwpe-backpacks";

/** v29's ray ramp (brief 27), red for heavy-for-volume to teal for light, as computed `rgb()` strings. */
const RAYS: Record<ColorScheme, Record<number, string>> = {
  light: {
    60: "rgb(178, 58, 40)",
    55: "rgb(188, 80, 48)",
    50: "rgb(196, 108, 55)",
    45: "rgb(193, 133, 60)",
    40: "rgb(164, 142, 59)",
    35: "rgb(124, 156, 77)",
    30: "rgb(92, 148, 90)",
    25: "rgb(63, 143, 99)",
    20: "rgb(46, 138, 112)",
    15: "rgb(27, 131, 120)",
  },
  dark: {
    60: "rgb(232, 112, 92)",
    55: "rgb(236, 129, 96)",
    50: "rgb(238, 148, 102)",
    45: "rgb(232, 168, 99)",
    40: "rgb(217, 188, 99)",
    35: "rgb(169, 198, 111)",
    30: "rgb(134, 194, 127)",
    25: "rgb(103, 188, 140)",
    20: "rgb(82, 183, 154)",
    15: "rgb(69, 176, 164)",
  },
};

/** Ray opacity in each theme: full in light so every ray reaches 3:1 on the sheet; dark rays clear 3:1 at 0.8. */
const RAY_OPACITY: Record<ColorScheme, string> = { light: "1", dark: "0.8" };

/** WCAG contrast of two `rgb()` colours given as channel lists. */
function contrast(a: readonly number[], b: readonly number[]): number {
  const luminance = (rgb: readonly number[]) => {
    const [r = 0, g = 0, b = 0] = rgb.map((c) => {
      const s = c / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [la, lb] = [luminance(a), luminance(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const channels = (colour: string): number[] => (colour.match(/[\d.]+/g) ?? []).map(Number).slice(0, 3);

/** The stroke as painted: its colour blended over the background at the stroke's opacity, as the browser composites it. */
const composite = (stroke: string, background: string, opacity: number): number[] => {
  const bg = channels(background);
  return channels(stroke).map((c, i) => c * opacity + (bg[i] ?? 0) * (1 - opacity));
};

/** `--ink` in each theme (styles.css: #182739 and #dde5ed). */
const INK: Record<ColorScheme, string> = { light: "rgb(24, 39, 57)", dark: "rgb(221, 229, 237)" };

const schemeOf = (projectName: string): ColorScheme => (projectName.endsWith("-dark") ? "dark" : "light");

/** Each ray group's density, line stroke and line style, in drawing order, with the chart's opaque background. */
const rays = (page: Page) =>
  page.locator(".chart g[class^='r']").evaluateAll((groups) => {
    let el: Element | null = groups[0]?.closest("svg") ?? null;
    let background = "rgb(0, 0, 0)";
    while (el) {
      const colour = getComputedStyle(el).backgroundColor;
      if (Number((colour.match(/[\d.]+/g) ?? [])[3] ?? 1) > 0) {
        background = colour;
        break;
      }
      el = el.parentElement;
    }
    return groups.map((g) => {
      const line = g.querySelector("line.ray") as SVGLineElement;
      const style = getComputedStyle(line);
      return {
        rate: Number(g.getAttribute("class")?.slice(1)),
        stroke: style.stroke,
        width: style.strokeWidth,
        dash: style.strokeDasharray,
        opacity: style.opacity,
        background,
      };
    });
  });

/** WCAG relative luminance contrast of each chart text's fill against the first opaque background behind the chart. */
const textContrasts = (page: Page) =>
  page.locator(".chart").evaluate((svg) => {
    const channels = (colour: string) => (colour.match(/[\d.]+/g) ?? []).map(Number);
    const luminance = (colour: string) => {
      const [r = 0, g = 0, b = 0] = channels(colour).map((c) => {
        const s = c / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    let el: Element | null = svg;
    let background = "rgba(0, 0, 0, 0)";
    while (el) {
      const colour = getComputedStyle(el).backgroundColor;
      if ((channels(colour)[3] ?? 1) > 0) {
        background = colour;
        break;
      }
      el = el.parentElement;
    }
    const lb = luminance(background);
    return [...svg.querySelectorAll("text")].map((text) => {
      const style = getComputedStyle(text);
      const lt = luminance(style.fill);
      return {
        text: text.textContent?.trim() ?? "",
        ray: text.classList.contains("ray-l"),
        model: text.classList.contains("lbl"),
        ratio: (Math.max(lt, lb) + 0.05) / (Math.min(lt, lb) + 0.05),
        background,
        halo: {
          stroke: style.stroke,
          width: style.strokeWidth,
          paintOrder: style.paintOrder,
          join: style.strokeLinejoin,
        },
      };
    });
  });

const axes = (page: Page) =>
  page.locator(".chart line.ax").evaluateAll((lines) =>
    lines.map((line) => {
      const style = getComputedStyle(line);
      return { stroke: style.stroke, width: style.strokeWidth };
    }),
  );

async function expectChartIn(page: Page, scheme: ColorScheme): Promise<void> {
  const drawn = await rays(page);
  expect(drawn.map((r) => r.rate)).toEqual([60, 55, 50, 45, 40, 35, 30, 25, 20, 15]);
  for (const ray of drawn) {
    expect(ray, `${ray.rate} g/L`).toEqual({
      rate: ray.rate,
      stroke: RAYS[scheme][ray.rate],
      width: "1.25px",
      dash: "6px, 5px",
      opacity: RAY_OPACITY[scheme],
      background: ray.background,
    });
    // WCAG 1.4.11: the ray as painted, blended with the chart background at its opacity, reaches 3:1 against it.
    const painted = composite(ray.stroke, ray.background, Number(ray.opacity));
    expect(contrast(painted, channels(ray.background)), `${ray.rate} g/L as painted`).toBeGreaterThanOrEqual(3);
  }
  const contrasts = await textContrasts(page);
  expect(contrasts.filter((t) => t.ray)).toHaveLength(20);
  for (const t of contrasts) expect(t.ratio, `"${t.text}" against the chart background`).toBeGreaterThanOrEqual(4.5);
  // Model labels carry a halo in the chart's background colour, painted under the ink, so a ray crossing a label
  // meets the halo, not the letters.
  const models = contrasts.filter((t) => t.model);
  expect(models.length).toBeGreaterThan(0);
  for (const t of models) {
    expect(t.halo, `"${t.text}" halo`).toEqual({
      stroke: t.background,
      width: "3.5px",
      paintOrder: "stroke",
      join: "round",
    });
  }
  expect(await axes(page)).toEqual([
    { stroke: INK[scheme], width: "1.4px" },
    { stroke: INK[scheme], width: "1.4px" },
  ]);
}

test("the chart's rays take their colour tokens, its text reads at 4.5:1 and its axes are ink, in the system scheme", async ({
  page,
}, testInfo) => {
  await page.goto(LISTING);
  await expectChartIn(page, schemeOf(testInfo.project.name));
});

test("the chart follows an explicit theme either way", async ({ page }) => {
  // The controls start after the first paint and apply the stored theme; set ours once they have.
  await gotoReady(page, LISTING);
  for (const theme of ["light", "dark"] as const) {
    await page.evaluate((value) => {
      document.documentElement.dataset.theme = value;
    }, theme);
    await expectChartIn(page, theme);
  }
});

test("the chart has a variant bar behind the dots and no inline style", async ({ page }) => {
  await page.goto(LISTING);
  const svg = page.locator(".chart");
  expect(await svg.locator("[style]").count()).toBe(0);
  const order = await svg.evaluate((el) => [...el.children].map((child) => child.getAttribute("class") ?? ""));
  const firstDot = order.findIndex((c) => c.split(" ").includes("dot"));
  // A bar carries its model's build class too (`vbar c-<class>`), so bars are found by their class token.
  const bars = order.flatMap((c, i) => (c.split(" ").includes("vbar") ? [i] : []));
  // The listing has models with builds of different weights at one volume, so a bar must be there to check.
  expect(bars.length).toBeGreaterThan(0);
  expect(firstDot).toBeGreaterThan(-1);
  for (const i of bars) expect(i).toBeLessThan(firstDot);
});

test("the chart draws one dot per point of each model: no small dot over another dot of its model", async ({
  page,
}) => {
  await page.goto(LISTING);
  // Dots are circles, and squares for ultralight models (feat/31); a square's centre is its corner plus half its side.
  const dots = await page.locator(".chart .dot").evaluateAll((marks) =>
    marks.map((d) => {
      const at = (name: string) => Number(d.getAttribute(name));
      const centre =
        d.tagName.toLowerCase() === "rect"
          ? [at("x") + at("width") / 2, at("y") + at("height") / 2]
          : [at("cx"), at("cy")];
      return { model: d.getAttribute("data-m"), centre: centre.map((v) => Math.round(v * 10) / 10).join(",") };
    }),
  );
  expect(dots.length).toBeGreaterThan(0);
  // Every dot names its model; two models may share a point, one model's dots never do.
  for (const dot of dots) expect(dot.model).toMatch(/^[a-z0-9-]+$/);
  const perModel = dots.map((d) => `${d.model} ${d.centre}`);
  expect(new Set(perModel).size).toBe(perModel.length);
});
