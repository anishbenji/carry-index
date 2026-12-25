import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { chartName } from "../apps/web/src/chart.ts";
import { cardPages, gotoReady, listCount, paged } from "./ready.ts";
import type { ColorScheme } from "./themes.ts";

// The list whose chart is drawn at build time. The others load theirs (`weight-chart.spec.ts`).
const LISTING = "/pouches";

const RAYS: Record<ColorScheme, Record<number, string>> = {
  light: {
    65: "rgb(150, 36, 52)",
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
    65: "rgb(230, 102, 128)",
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

const RAY_OPACITY: Record<ColorScheme, string> = { light: "1", dark: "0.8" };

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

const composite = (stroke: string, background: string, opacity: number): number[] => {
  const bg = channels(background);
  return channels(stroke).map((c, i) => c * opacity + (bg[i] ?? 0) * (1 - opacity));
};

const INK: Record<ColorScheme, string> = { light: "rgb(24, 39, 57)", dark: "rgb(221, 229, 237)" };

const schemeOf = (projectName: string): ColorScheme => (projectName.endsWith("-dark") ? "dark" : "light");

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
        rate: Number(g.classList[0]?.slice(1)),
        stroke: style.stroke,
        width: style.strokeWidth,
        dash: style.strokeDasharray,
        opacity: style.opacity,
        background,
      };
    });
  });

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
  expect(drawn.map((r) => r.rate)).toEqual([65, 60, 55, 50, 45, 40, 35, 35]);
  for (const ray of drawn) {
    expect(ray, `${ray.rate} g/L`).toEqual({
      rate: ray.rate,
      stroke: RAYS[scheme][ray.rate],
      width: "1.25px",
      dash: "6px, 5px",
      opacity: RAY_OPACITY[scheme],
      background: ray.background,
    });
    const painted = composite(ray.stroke, ray.background, Number(ray.opacity));
    expect(contrast(painted, channels(ray.background)), `${ray.rate} g/L as painted`).toBeGreaterThanOrEqual(3);
  }
  const contrasts = await textContrasts(page);
  expect(contrasts.filter((t) => t.ray)).toHaveLength(12);
  for (const t of contrasts) expect(t.ratio, `"${t.text}" against the chart background`).toBeGreaterThanOrEqual(4.5);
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

test(
  "the chart's rays take their colour tokens, its text reads at 4.5:1 and its axes are ink, in the system scheme",
  { tag: "@desktop" },
  async ({ page }, testInfo) => {
    await page.goto(LISTING);
    await expectChartIn(page, schemeOf(testInfo.project.name));
  },
);

test("the chart follows an explicit theme either way", { tag: "@desktop" }, async ({ page }) => {
  await gotoReady(page, LISTING);
  for (const theme of ["light", "dark"] as const) {
    await page.evaluate((value) => {
      document.documentElement.dataset.theme = value;
    }, theme);
    await expectChartIn(page, theme);
  }
});

test("the chart has a variant bar behind the dots and no inline style", { tag: "@once" }, async ({ page }) => {
  await page.goto(LISTING);
  const svg = page.locator(".chart");
  expect(await svg.locator("[style]").count()).toBe(0);
  const order = await svg.evaluate((el) => [...el.children].map((child) => child.getAttribute("class") ?? ""));
  const firstDot = order.findIndex((c) => c.split(" ").includes("dot"));
  const bars = order.flatMap((c, i) => (c.split(" ").includes("vbar") ? [i] : []));
  expect(bars.length).toBeGreaterThan(0);
  expect(firstDot).toBeGreaterThan(-1);
  for (const i of bars) expect(i).toBeLessThan(firstDot);
});

test("the chart draws one dot per point of each model: no small dot over another dot of its model", {
  tag: "@once",
}, async ({ page }) => {
  await page.goto(LISTING);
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
  for (const dot of dots) expect(dot.model).toMatch(/^[a-z0-9-]+$/);
  const perModel = dots.map((d) => `${d.model} ${d.centre}`);
  expect(new Set(perModel).size).toBe(perModel.length);
});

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
        opacity: Number(getComputedStyle(line).opacity) * Number(getComputedStyle(line).strokeOpacity),
      };
    });
  });

const visibleRayLabels = (page: Page) =>
  page
    .locator(".chart text.ray-l")
    .evaluateAll((texts) =>
      texts.filter((t) => getComputedStyle(t).opacity === "1").map((t) => t.textContent?.trim() ?? ""),
    );

// The chart uses content-visibility: auto; scroll it into view and wait a frame so transitions start.
async function showChart(page: Page): Promise<void> {
  await page.locator("#map").scrollIntoViewIfNeeded();
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

const settle = async (page: Page) => {
  await showChart(page);
  // `finished` rejects when a redraw cancels the animation, so wait again for whatever replaced it.
  await page.evaluate(async () => {
    // An animation in a card the browser skips (`content-visibility: auto`) stands still, so it would never finish.
    const drawn = ({ effect }: Animation) =>
      (effect as KeyframeEffect | null)?.target?.checkVisibility({ contentVisibilityAuto: true }) !== false;
    const moving = () => document.getAnimations().filter((a) => a.playState === "running" && drawn(a));
    for (let now = moving(); now.length > 0; now = moving())
      await Promise.allSettled(now.map((animation) => animation.finished));
  });
};

const unitTextVisibility = (page: Page) =>
  page.locator(".chart text.u-m, .chart text.u-i").evaluateAll((texts) =>
    texts.map((t) => ({
      unit: t.classList.contains("u-m") ? "metric" : "imperial",
      visibility: getComputedStyle(t).visibility,
    })),
  );

async function expectLinesIn(page: Page, unit: "metric" | "imperial"): Promise<void> {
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

test("pressing Imperial turns each line to its round L/lb rate and Metric turns it back (F-3, F-4)", {
  tag: "@light",
}, async ({ page }) => {
  await page.goto(LISTING);
  await expectLinesIn(page, "metric");
  expect(await visibleRayLabels(page)).toEqual([
    "800\u202fg/L",
    "560\u202fg/L",
    "400\u202fg/L",
    "280\u202fg/L",
    "200\u202fg/L",
    "140\u202fg/L",
    "100\u202fg/L",
  ]);
  await page.locator('[data-units-set="imperial"]').click();
  await settle(page);
  await expectLinesIn(page, "imperial");
  expect(await visibleRayLabels(page)).toEqual([
    "1\u202fL/lb",
    "2\u202fL/lb",
    "3\u202fL/lb",
    "4\u202fL/lb",
    "5\u202fL/lb",
  ]);
  await page.locator('[data-units-set="metric"]').click();
  await settle(page);
  await expectLinesIn(page, "metric");
});

test("halfway through the switch each line sits between its two rates", { tag: "@light" }, async ({ page }) => {
  await gotoReady(page, LISTING);
  await showChart(page);
  const held = await page.evaluate(() => {
    const button = document.querySelector<HTMLElement>('[data-units-set="imperial"]');
    if (!button) throw new Error("missing imperial button");
    button.click();
    const chart = document.querySelector(".chart");
    if (chart) void chart.getBoundingClientRect();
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
  // The four rates /pouches draws in both units: 400, 200, 140 and 100 g/L turn to 1, 2, 3 and 5 L/lb.
  expect(moving).toBe(4);
  expect(await visibleRayLabels(page)).toEqual([]);
  const painted = await page
    .locator(".chart text.ray-l")
    .evaluateAll(
      (texts) =>
        texts.map((t) => getComputedStyle(t)).filter((s) => Number(s.opacity) > 0 && s.visibility === "visible").length,
    );
  expect(painted).toBe(0);
});

test("with reduced motion the switch is instant", { tag: "@light" }, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await gotoReady(page, LISTING);
  await showChart(page);
  const chartAnimations = await page.evaluate(() => {
    const button = document.querySelector<HTMLElement>('[data-units-set="imperial"]');
    if (!button) throw new Error("missing imperial button");
    button.click();
    const chart = document.querySelector(".chart");
    if (chart) void chart.getBoundingClientRect();
    return document.getAnimations().filter((a) => (a.effect as KeyframeEffect | null)?.target?.closest(".chart"))
      .length;
  });
  expect(chartAnimations).toBe(0);
  await expectLinesIn(page, "imperial");
});

test("a page loaded in imperial draws the lines in place, with no transition", { tag: "@light" }, async ({ page }) => {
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

for (const route of [LISTING, "/backpacks", "/backpacks/uhmwpe", "/slings"]) {
  test(`${route} keeps every full bag name clear of marks, and its lines unbroken`, async ({ page, isMobile }) => {
    await page.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1280, height: 800 });
    // A list split into pages shows some of its bags on each, takes a shared filter as it loads and charts them all.
    const split = await paged(page.request, route);
    const interactive = route !== LISTING;
    const total = split || interactive ? await listCount(page.request, route) : 0;
    const filter = route === LISTING ? "" : route === "/slings" ? "?type=sling" : "?volume=20-24";
    await gotoReady(page, route + filter);
    // The shared volume filter replaces cards. Wait for it before reading card names across two browser calls.
    if (interactive && (split || route === "/slings")) {
      await showChart(page);
      await expect(page.locator("#vplot [data-dim]").first()).toBeAttached();
    }
    await page.evaluate(() => document.fonts.ready);
    const check = async () => {
      await settle(page);
      // The chart may name a bag differently from its card (`chartName`), so each label is checked against that name.
      const cards = await page
        .locator(".cards .card")
        .evaluateAll((all) => all.map((card) => [card.id, card.querySelector(".card-link")?.textContent?.trim()]));
      const given = {
        total,
        names: Object.fromEntries(
          cards.map(([id = "", name]) => [id, name && chartName({ slug: id.replace(/^bag-/, ""), name })]),
        ),
      };
      if (interactive) {
        const plot = page.locator("#vplot");
        await expect(plot.locator("[data-point]")).toHaveCount(total);
        await expect(plot.locator("[data-point] text").first()).toBeVisible();
        const issues = await plot.evaluate((root, given) => {
          const bounds = root.querySelector<SVGRectElement>("clipPath rect")?.getBBox();
          if (!bounds) throw Error("Missing plot");
          const problems: string[] = [];
          const groups = [...root.querySelectorAll<SVGGElement>("[data-point]")];
          const names = [...root.querySelectorAll<SVGTextElement>("[data-point] text")];
          const gap = (r: DOMRect, x: number, y: number) =>
            Math.hypot(Math.max(r.left - x, x - r.right, 0), Math.max(r.top - y, y - r.bottom, 0));
          const overlap = (a: DOMRect, b: DOMRect) =>
            a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
          // getBBox leaves out the element's own transform, and the omitted stretch's label is turned on its side.
          const box = (el: SVGGraphicsElement) => {
            const { left, right, top, bottom } = DOMRect.fromRect(el.getBBox());
            let turn = new DOMMatrix();
            for (const { matrix } of el.transform.baseVal) turn = turn.multiply(DOMMatrix.fromMatrix(matrix));
            const corners = [
              [left, top],
              [right, top],
              [left, bottom],
              [right, bottom],
            ].map(([x, y]) => new DOMPoint(x, y).matrixTransform(turn));
            const [xs, ys] = [corners.map((c) => c.x), corners.map((c) => c.y)];
            const [x, y] = [Math.min(...xs), Math.min(...ys)];
            return new DOMRect(x, y, Math.max(...xs) - x, Math.max(...ys) - y);
          };
          for (const g of groups) {
            const lines = [...g.querySelectorAll("text")];
            const slug = g.dataset.m;
            if (!lines.length) continue;
            const name = lines.map((l) => l.textContent).join(" ");
            const card = given.names[`bag-${slug}`];
            if ((card && card !== name) || !name || name.includes("…") || g.hasAttribute("data-dim"))
              problems.push(`wrong label ${slug}`);
            const marks = [...g.querySelectorAll<SVGGraphicsElement>(".build-dot,.range-bar")].map(box);
            const leader = g.querySelector<SVGPathElement>(".leader");
            if (leader) {
              const start = leader.getPointAtLength(0),
                end = leader.getPointAtLength(leader.getTotalLength());
              if (
                !marks.some((m) => gap(m, start.x, start.y) < 0.1) ||
                !lines.some((l) => gap(box(l), end.x, end.y) < 11)
              )
                problems.push(`detached ${name}`);
            } else if (
              !marks.some((m) =>
                lines.some(
                  (l) => gap(box(l), m.x + m.width / 2, Math.max(m.top, Math.min(m.bottom, box(l).y + 6))) <= 16,
                ),
              )
            )
              problems.push(`wrong neighbour ${name}`);
            for (const line of lines) {
              const r = box(line),
                style = getComputedStyle(line);
              if (
                style.paintOrder !== "stroke" ||
                style.strokeWidth !== "3.5px" ||
                style.stroke !== getComputedStyle(document.querySelector(".sheet") ?? document.body).backgroundColor ||
                style.opacity !== "1" ||
                style.strokeOpacity !== "1"
              )
                problems.push(`halo ${name}`);
              if (
                !r.width ||
                !r.height ||
                r.left < bounds.x ||
                r.right > bounds.x + bounds.width ||
                r.top < bounds.y ||
                r.bottom > bounds.y + bounds.height
              )
                problems.push(`outside ${name}`);
              if (names.some((other) => other !== line && overlap(r, box(other))))
                problems.push(`label overlap ${name}`);
              for (const mark of root.querySelectorAll<SVGGraphicsElement>(
                "[data-point]:not([data-dim]) :is(.build-dot,.range-bar),svg.chart > g > text,svg.chart > g > g:not([data-point]) > text",
              ))
                if (overlap(r, box(mark))) problems.push(`mark overlap ${name}`);
              for (const path of root.querySelectorAll<SVGPathElement>(".leader")) {
                for (let n = 0; n <= path.getTotalLength(); n++) {
                  const pt = path.getPointAtLength(n);
                  if (gap(r, pt.x, pt.y) < (path === leader ? 0.01 : 2.25)) {
                    problems.push(`pointer overlap ${name}`);
                    break;
                  }
                }
              }
            }
          }
          for (const ray of root.querySelectorAll(".ray"))
            if (ray.closest("[mask]") || ray.closest("[clip-path]")?.getAttribute("clip-path") !== "url(#chartPlot)")
              problems.push("cut guide");
          return problems;
        }, given);
        expect(issues).toEqual([]);
        return;
      }
      const problems = await page.locator("svg.chart").evaluate((svg, given) => {
        const labels = [...svg.querySelectorAll<SVGTextElement>("text.lbl")];
        const cards = [...document.querySelectorAll(".cards .card")];
        const issues: string[] = [];
        if (!cards.length || (given.total || cards.length) !== labels.length) issues.push("label count");
        const bounds = (svg as SVGSVGElement).viewBox.baseVal;
        const axes = [...svg.querySelectorAll<SVGLineElement>("line.ax")].map((line) => line.getBBox());
        const leaders = [...svg.querySelectorAll<SVGLineElement>("line.leader")];
        const obstacles = [...svg.querySelectorAll<SVGGraphicsElement>(".dot,.vbar,.leader,.ax,text")].filter(
          (el) => getComputedStyle(el).visibility === "visible",
        );
        let ground: Element | null = svg;
        while (ground && getComputedStyle(ground).backgroundColor === "rgba(0, 0, 0, 0)") ground = ground.parentElement;
        const behind = ground && getComputedStyle(ground).backgroundColor;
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
          const charted = given.names[card.id];
          if (!name || !label || label.textContent !== charted || label.querySelector("title") || name.includes("…")) {
            issues.push(`missing or cut ${name}`);
          }
        }
        for (const label of labels) {
          const name = label.textContent;
          const b = DOMRect.fromRect(label.getBBox());
          if (
            b.left < Math.min(...axes.map((a) => a.x)) ||
            b.top < Math.min(...axes.map((a) => a.y)) ||
            b.right > Math.max(...axes.map((a) => a.x + a.width)) ||
            b.bottom > Math.max(...axes.map((a) => a.y + a.height))
          )
            issues.push(`${name} outside plot`);
          const dot = svg.querySelector<SVGGraphicsElement>(`.dot:not(.dot-2)[data-m="${label.dataset.m}"]`)?.getBBox();
          if (!dot) throw new Error(`Missing dot for ${name}`);
          const x = dot.x + dot.width / 2;
          const y = dot.y + dot.height / 2;
          const gap = (px: number, py: number) =>
            Math.hypot(Math.max(b.left - px, px - b.right, 0), Math.max(b.top - py, py - b.bottom, 0));
          if (
            gap(x, y) > 16 &&
            !leaders.some(
              (l) =>
                l.dataset.m === label.dataset.m &&
                Math.hypot(l.x1.baseVal.value - x, l.y1.baseVal.value - y) <= 8 &&
                gap(l.x2.baseVal.value, l.y2.baseVal.value) <= 10,
            )
          )
            issues.push(`${name} detached from dot`);
          if (!b.width || !b.height || b.x < 0 || b.y < 0 || b.right > bounds.width || b.bottom > bounds.height)
            issues.push(`${name} outside chart`);
          const halo = getComputedStyle(label);
          const solid = halo.opacity === "1" && halo.strokeOpacity === "1" && halo.stroke === behind;
          if (!solid || halo.paintOrder !== "stroke" || halo.strokeWidth !== "3.5px")
            issues.push(`${name} has no halo`);
          for (const other of obstacles) {
            if (other === label) continue;
            // The box around a slanted leader is mostly empty, so a leader is followed point by point instead. Another
            // name's leader must also clear this name's halo: half of each stroke, 1.75 and 0.5.
            const clear = other.matches(".leader") && other.dataset.m !== label.dataset.m ? 2.25 : 0;
            const boxes = other.matches(".leader")
              ? Array.from({ length: Math.ceil((other as SVGLineElement).getTotalLength()) + 1 }, (_, at) => {
                  const p = (other as SVGLineElement).getPointAtLength(at);
                  return new DOMRect(p.x - clear, p.y - clear, 2 * clear, 2 * clear);
                })
              : [DOMRect.fromRect(other.getBBox())];
            if (boxes.some((a) => b.left < a.right && a.left < b.right && b.top < a.bottom && a.top < b.bottom))
              issues.push(`${name} overlaps ${other.outerHTML}`);
          }
        }
        return issues;
      }, given);
      expect(problems).toEqual([]);
    };
    await check();
    await page.locator('[data-units-set="imperial"]').click();
    await check();
    if (interactive) {
      if (!split && route !== "/slings")
        await page.getByRole("button", { name: "Apply shared filters and sort" }).click();
      await expect(page.locator("#vplot [data-dim]").first()).toBeAttached();
      await check();
      await page.locator('[data-units-set="metric"]').click();
      await check();
    }
    if (split) {
      // Only the first page has the chart (ADR-0056 amendment, point 10); it stays when the others open in place.
      const [first = route, ...rest] = await cardPages(page.request, route);
      await gotoReady(page, first);
      await check();
      for (const address of rest) {
        await page.locator(`[data-pages] a[href="${address}"]`).click();
        await expect(page).toHaveURL(address);
        await check();
      }
    }
  });
}
