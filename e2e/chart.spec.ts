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

/** `--in` in each theme (styles.css: #182739 and #dde5ed). */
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
        // The first class is the density (`r60`); a slot class (`s0`) and `no-i` may follow it.
        rate: Number(g.classList[0]?.slice(1)),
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
  // Both units' line labels are drawn (one fades in as the other fades out): one per line in each unit, metric's ten
  // and imperial's nine on this listing.
  expect(contrasts.filter((t) => t.ray)).toHaveLength(19);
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

/** The viewBox angle of each slot's line in each unit as the build set it, and the line as the browser draws it. */
const slotLines = (page: Page) =>
  page.locator(".chart").evaluate((svg) => {
    const ctm = (svg as SVGSVGElement).getScreenCTM();
    if (!ctm) throw new Error("the chart has no screen matrix");
    const inverse = ctm.inverse();
    const toViewBox = (x: number, y: number) => new DOMPoint(x, y).matrixTransform(inverse);
    return [...svg.querySelectorAll<SVGGElement>("g[class^='r']")].map((g) => {
      const line = g.querySelector("line.ray") as SVGLineElement;
      const at = /translate\(([-\d.]+)[ ,]([-\d.]+)\)/.exec(line.parentElement?.getAttribute("transform") ?? "");
      const origin = { x: Number(at?.[1]), y: Number(at?.[2]) };
      const length = Number(line.getAttribute("x2"));
      const style = getComputedStyle(g);
      const angle = (name: string) => Number.parseFloat(style.getPropertyValue(name));
      // The line runs up and to the right from the origin, so its far end is its box's top-right corner.
      const box = line.getBoundingClientRect();
      const far = toViewBox(box.right, box.top);
      const near = toViewBox(box.left, box.bottom);
      return {
        slot: g.getAttribute("class") ?? "",
        origin,
        length,
        metric: angle("--a-m"),
        imperial: angle("--ai"),
        near: { x: near.x, y: near.y },
        far: { x: far.x, y: far.y },
        drawn: (Math.atan2(far.y - origin.y, far.x - origin.x) * 180) / Math.PI,
        // As painted: the theme's opacity times the unit fade's stroke-opacity.
        opacity: Number(getComputedStyle(line).opacity) * Number(getComputedStyle(line).strokeOpacity),
      };
    });
  });

/** The line labels a reader sees: those at full opacity, in drawing order. */
const visibleRayLabels = (page: Page) =>
  page
    .locator(".chart text.ray-l")
    .evaluateAll((texts) =>
      texts.filter((t) => getComputedStyle(t).opacity === "1").map((t) => t.textContent?.trim() ?? ""),
    );

/**
 * Brings the chart into view, as a reader who switched units would scroll to it, and waits a frame: `#map` uses
 * `content-visibility: auto`, so while it is off screen its style waits, and the switch's transitions start once it is
 * drawn (#52). On a phone the units switch sits far above the chart.
 */
async function showChart(page: Page): Promise<void> {
  await page.locator("#map").scrollIntoViewIfNeeded();
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

const settle = async (page: Page) => {
  await showChart(page);
  await page.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished)));
};

/** The computed visibility of every chart text tagged with a unit (ticks and line labels), by its unit. */
const unitTextVisibility = (page: Page) =>
  page.locator(".chart text.u-m, .chart text.u-i").evaluateAll((texts) =>
    texts.map((t) => ({
      unit: t.classList.contains("u-m") ? "metric" : "imperial",
      visibility: getComputedStyle(t).visibility,
    })),
  );

/** Each slot's line drawn from the build's origin, at the build's angle for `unit`, to the build's length. */
async function expectLinesIn(page: Page, unit: "metric" | "imperial"): Promise<void> {
  // Once settled, the unit not showing is hidden (`visibility`) as well as faded out.
  const texts = await unitTextVisibility(page);
  for (const u of ["metric", "imperial"] as const) {
    const visibility = [...new Set(texts.filter((t) => t.unit === u).map((t) => t.visibility))];
    expect(visibility, `${u} chart text in ${unit}`).toEqual([u === unit ? "visible" : "hidden"]);
  }
  const lines = await slotLines(page);
  expect(lines.length).toBeGreaterThanOrEqual(5);
  for (const line of lines) {
    const angle = line[unit];
    const radians = (angle * Math.PI) / 180;
    const end = {
      x: line.origin.x + line.length * Math.cos(radians),
      y: line.origin.y + line.length * Math.sin(radians),
    };
    // The box includes the stroke's half-width (well under 2 viewBox units at any of the projects' sizes).
    expect(Math.abs(line.near.x - line.origin.x), `${line.slot} start x`).toBeLessThan(2);
    expect(Math.abs(line.near.y - line.origin.y), `${line.slot} start y`).toBeLessThan(2);
    expect(Math.abs(line.far.x - end.x), `${line.slot} end x`).toBeLessThan(2);
    expect(Math.abs(line.far.y - end.y), `${line.slot} end y`).toBeLessThan(2);
    const hidden = line.slot.split(" ").includes(unit === "metric" ? "no-m" : "no-i");
    expect(line.opacity === 0, `${line.slot} hidden in ${unit}`).toBe(hidden);
  }
  const labels = await visibleRayLabels(page);
  expect(labels.length).toBeGreaterThanOrEqual(5);
  for (const label of labels) {
    if (unit === "metric") {
      expect(label).toMatch(/^\d+\u202fg\/L$/);
      expect(Number.parseInt(label, 10) % 5, label).toBe(0);
    } else expect(label).toMatch(/^\d+\u202fL\/lb$/);
  }
}

test("pressing Imperial turns each line to its round L/lb rate and Metric turns it back (F-3, F-4)", async ({
  page,
}) => {
  await page.goto(LISTING);
  await expectLinesIn(page, "metric");
  expect(await visibleRayLabels(page)).toEqual([
    "60\u202fg/L",
    "55\u202fg/L",
    "50\u202fg/L",
    "45\u202fg/L",
    "40\u202fg/L",
    "35\u202fg/L",
    "30\u202fg/L",
    "25\u202fg/L",
    "20\u202fg/L",
    "15\u202fg/L",
  ]);
  await page.locator('[data-units-set="imperial"]').click();
  await settle(page);
  await expectLinesIn(page, "imperial");
  expect(await visibleRayLabels(page)).toEqual([
    "7\u202fL/lb",
    "8\u202fL/lb",
    "9\u202fL/lb",
    "10\u202fL/lb",
    "11\u202fL/lb",
    "12\u202fL/lb",
    "15\u202fL/lb",
    "20\u202fL/lb",
    "30\u202fL/lb",
  ]);
  await page.locator('[data-units-set="metric"]').click();
  await settle(page);
  await expectLinesIn(page, "metric");
});

test("halfway through the switch each line sits between its two rates", async ({ page }) => {
  await page.goto(LISTING);
  await page.locator('[data-units-set="imperial"]').click();
  await showChart(page);
  // Hold every running transition at 260 ms, half of the lines' 520 ms, instead of waiting on the clock.
  const held = await page.evaluate(() => {
    const running = document.getAnimations();
    for (const animation of running) {
      animation.pause();
      animation.currentTime = 260;
    }
    return running.length;
  });
  expect(held).toBeGreaterThan(0);
  const lines = await slotLines(page);
  let moving = 0;
  for (const line of lines) {
    const [low, high] = [Math.min(line.metric, line.imperial), Math.max(line.metric, line.imperial)];
    if (high - low < 0.5) continue;
    moving++;
    expect(line.drawn, line.slot).toBeGreaterThan(low + 0.1);
    expect(line.drawn, line.slot).toBeLessThan(high - 0.1);
  }
  expect(moving).toBeGreaterThanOrEqual(5);
  // At the midpoint the outgoing labels have faded out and the incoming ones have not started: none shows.
  expect(await visibleRayLabels(page)).toEqual([]);
  // Not even faintly: a crossfade that overlapped both sets at part opacity would paint some here.
  const painted = await page
    .locator(".chart text.ray-l")
    .evaluateAll(
      (texts) =>
        texts.map((t) => getComputedStyle(t)).filter((s) => Number(s.opacity) > 0 && s.visibility === "visible").length,
    );
  expect(painted).toBe(0);
});

test("with reduced motion the switch is instant", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(LISTING);
  await page.locator('[data-units-set="imperial"]').click();
  // On screen first: an off-screen chart is not drawn, so it would run no animation whatever its motion settings.
  await showChart(page);
  const chartAnimations = await page.evaluate(
    () => document.getAnimations().filter((a) => (a.effect as KeyframeEffect | null)?.target?.closest(".chart")).length,
  );
  expect(chartAnimations).toBe(0);
  await expectLinesIn(page, "imperial");
});

test("a page loaded in imperial draws the lines in place, with no transition", async ({ page }) => {
  await page.goto(LISTING);
  await page.locator('[data-units-set="imperial"]').click();
  await page.reload();
  await showChart(page);
  const chartAnimations = await page.evaluate(
    () => document.getAnimations().filter((a) => (a.effect as KeyframeEffect | null)?.target?.closest(".chart")).length,
  );
  expect(chartAnimations).toBe(0);
  await expectLinesIn(page, "imperial");
});

for (const route of [LISTING, "/backpacks"]) {
  test(`${route} keeps every full bag name clear of marks, and its lines unbroken`, async ({ page, isMobile }) => {
    await page.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1280, height: 800 });
    await gotoReady(page, route === "/backpacks" ? "/backpacks?volume=20-24" : route);
    await page.evaluate(() => document.fonts.ready);
    const check = async () => {
      await settle(page);
      const problems = await page.locator("svg.chart").evaluate((svg) => {
        const labels = [...svg.querySelectorAll<SVGTextElement>("text.lbl")];
        const cards = [...document.querySelectorAll(".cards .card")];
        const issues: string[] = [];
        if (!cards.length || cards.length !== labels.length) issues.push("label count");
        const bounds = (svg as SVGSVGElement).viewBox.baseVal;
        const obstacles = [...svg.querySelectorAll<SVGGraphicsElement>(".dot,.vbar,.leader,.ax,text")].filter(
          (el) => getComputedStyle(el).visibility === "visible",
        );
        let ground: Element | null = svg;
        while (ground && getComputedStyle(ground).backgroundColor === "rgba(0, 0, 0, 0)") ground = ground.parentElement;
        const behind = ground && getComputedStyle(ground).backgroundColor;
        // A line is only ever cut at the plot's edge: a name keeps it off its letters with its halo.
        const cut = [...svg.querySelectorAll(".grid,.ray")].flatMap((line) => {
          const clips: string[] = [];
          for (let el: Element | null = line; el && el !== svg; el = el.parentElement)
            for (const name of ["clip-path", "mask"]) if (el.hasAttribute(name)) clips.push(`${el.getAttribute(name)}`);
          return clips.filter((clip) => clip !== "url(#chartPlot)");
        });
        if (cut.length) issues.push(`cut lines ${cut}`);
        for (const card of cards) {
          const name = card.querySelector(".card-link")?.textContent?.trim();
          const label = labels.find((el) => card.id === `bag-${el.dataset.m}`);
          if (!name || !label || label.textContent !== name || label.querySelector("title") || name.includes("…")) {
            issues.push(`missing or cut ${name}`);
            continue;
          }
          const b = DOMRect.fromRect(label.getBBox());
          if (!b.width || !b.height || b.x < 0 || b.y < 0 || b.right > bounds.width || b.bottom > bounds.height)
            issues.push(`${name} outside chart`);
          const halo = getComputedStyle(label);
          // Filtered out or not, the halo is solid and in the colour behind the chart, so no line shows through a letter.
          const solid = halo.opacity === "1" && halo.strokeOpacity === "1" && halo.stroke === behind;
          if (!solid || halo.paintOrder !== "stroke" || halo.strokeWidth !== "3.5px")
            issues.push(`${name} has no halo`);
          for (const other of obstacles) {
            if (other === label) continue;
            const a = DOMRect.fromRect(other.getBBox());
            if (b.left < a.right && a.left < b.right && b.top < a.bottom && a.top < b.bottom)
              issues.push(`${name} overlaps ${other.outerHTML}`);
          }
        }
        return issues;
      });
      expect(problems).toEqual([]);
    };
    await check();
    await page.locator('[data-units-set="imperial"]').click();
    await check();
    if (route === "/backpacks") {
      await page.getByRole("button", { name: "Apply shared filters and sort" }).click();
      await expect(page.locator(".chart .lbl.dimmed").first()).toBeAttached();
      await check();
      await page.locator('[data-units-set="metric"]').click();
      await check();
    }
  });
}
