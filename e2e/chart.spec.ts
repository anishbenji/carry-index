import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { chartName } from "../apps/web/src/chart.ts";
import { formatCapacity, markEstimate } from "../apps/web/src/format.ts";
import type { GuideUnit } from "../apps/web/test/density-guides.ts";
import { guidesFor } from "../apps/web/test/density-guides.ts";
import type { PublicBuild } from "../packages/schema/src/public.ts";
import { chartedBags, listedBags } from "./charted-bags.ts";
import { exportedModels } from "./drawing-catalogue.ts";
import { cardPages, gotoReady, paged } from "./ready.ts";
import type { ColorScheme } from "./themes.ts";

/** A list whose chart is short enough to check every line, label and mark on it by value. */
const LISTING = "/pouches";

/** The colours a chart of at most twelve lines spreads over them, densest first, and the colour of each fabric's marks. */
const COLOURS: Record<ColorScheme, { rays: string[]; fabrics: Record<PublicBuild["fabric"], string> }> = {
  light: {
    rays: "#962434 #a52e2e #b23a28 #bc5030 #c46c37 #c1853c #a48e3b #7c9c4d #5c945a #3f8f63 #2e8a70 #1b8378".split(" "),
    fabrics: {
      nylon: "#163877",
      "x-pac": "#b7490b",
      uhmwpe: "#007763",
      ecopak: "#932182",
      canvas: "#734f08",
      polyester: "#697414",
    },
  },
  dark: {
    rays: "#e66680 #e76b6e #e8705c #ec8160 #ee9466 #e8a863 #d9bc63 #a9c66f #86c27f #67bc8c #52b79a #45b0a4".split(" "),
    fabrics: {
      nylon: "#73baff",
      "x-pac": "#ff9758",
      uhmwpe: "#46d6bd",
      ecopak: "#c8a1ff",
      canvas: "#ff82ab",
      polyester: "#c2d366",
    },
  },
};
/** The versions on that chart, from the exported catalogue. */
const versions = () => listedBags(LISTING).flatMap((m) => m.builds.filter((b) => b.capacityLitres !== null));
/** The captions of its lines, densest first. */
const captionsIn = (unit: GuideUnit) => guidesFor("slings", unit, versions()).map((rate) => `${rate} ${unit}`);

const channels = (colour: string): number[] =>
  colour.startsWith("#")
    ? [1, 3, 5].map((at) => Number.parseInt(colour.slice(at, at + 2), 16))
    : (colour.match(/[\d.]+/g) ?? []).map(Number).slice(0, 3);

function contrast(a: string, b: string): number {
  const luminance = (colour: string) => {
    const [r = 0, g = 0, b = 0] = channels(colour).map((c) => {
      const s = c / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [la, lb] = [luminance(a), luminance(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const schemeOf = (projectName: string): ColorScheme => (projectName.endsWith("-dark") ? "dark" : "light");
const svgOf = (page: Page) => page.locator("#vplot svg.chart");

/** The chart loads as it comes near and is drawn again after a change; `aria-busy` says when it has settled. */
async function openChart(page: Page): Promise<void> {
  await gotoReady(page, LISTING);
  await page.locator("#vplot").scrollIntoViewIfNeeded();
  await svgOf(page).locator("[data-point]").first().waitFor();
  await expect(svgOf(page)).toHaveAttribute("aria-busy", "false");
}

const textContrasts = (page: Page) =>
  svgOf(page).evaluate((svg) => {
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
        text: text.textContent ?? "",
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

async function expectChartIn(page: Page, scheme: ColorScheme): Promise<void> {
  const captions = captionsIn("g/L");
  const inks = COLOURS[scheme].rays;
  const rays = captions.map((_, i) => inks[Math.round((i * (inks.length - 1)) / (captions.length - 1))]);
  const used = new Set(versions().flatMap((b) => [b.fabric, ...(b.alsoFabrics ?? [])]));
  const fabrics = [...used].map((fabric) => COLOURS[scheme].fabrics[fabric]);
  await expect
    .poll(() =>
      svgOf(page)
        .locator(".ray")
        .evaluateAll((lines) => lines.map((line) => line.getAttribute("color"))),
    )
    .toEqual(rays);
  const strokes = await svgOf(page)
    .locator(".ray")
    .evaluateAll((lines) =>
      lines.map((line) => {
        const { strokeWidth, strokeDasharray } = getComputedStyle(line);
        return `${strokeWidth} / ${strokeDasharray}`;
      }),
    );
  expect(new Set(strokes)).toEqual(new Set(["1.25px / 6px, 5px"]));
  const marks = await svgOf(page)
    .locator(".build-dot,stop")
    .evaluateAll((all) => all.map((el) => el.getAttribute("stop-color") ?? el.getAttribute("fill") ?? ""));
  expect(new Set(marks.filter((paint) => !paint.startsWith("url(")))).toEqual(new Set(fabrics));
  const contrasts = await textContrasts(page);
  const ground = contrasts[0]?.background ?? "";
  for (const fabric of fabrics) expect(contrast(fabric, ground), `${fabric} marks`).toBeGreaterThanOrEqual(3);
  for (const label of captions) expect(contrasts.map((t) => t.text)).toContain(label);
  for (const t of contrasts) {
    expect(t.ratio, `"${t.text}" against the chart background`).toBeGreaterThanOrEqual(4.5);
    expect(t.halo, `"${t.text}" halo`).toEqual({
      stroke: t.background,
      width: "3.5px",
      paintOrder: "stroke",
      join: "round",
    });
  }
}

test(
  "the chart's lines and marks take their colours and its text reads at 4.5:1, in the system scheme",
  {
    tag: "@desktop",
  },
  async ({ page }, testInfo) => {
    await openChart(page);
    await expectChartIn(page, schemeOf(testInfo.project.name));
  },
);

test("the chart follows an explicit theme either way", { tag: "@desktop" }, async ({ page }) => {
  await openChart(page);
  for (const theme of ["light", "dark"] as const) {
    await page.evaluate((value) => {
      document.documentElement.dataset.theme = value;
    }, theme);
    await expectChartIn(page, theme);
  }
});

test("the chart has each range bar behind its bag's dots and no inline style", { tag: "@once" }, async ({ page }) => {
  await openChart(page);
  expect(await svgOf(page).locator("[style]").count()).toBe(0);
  const orders = await svgOf(page)
    .locator("[data-point]")
    .evaluateAll((bags) => bags.map((bag) => [...bag.children].map((mark) => mark.getAttribute("class") ?? "")));
  const ranges = orders.filter((order) => order.includes("range-bar"));
  expect(ranges.length).toBeGreaterThan(0);
  for (const order of ranges) expect(order.lastIndexOf("range-bar")).toBeLessThan(order.indexOf("build-dot"));
});

test("the chart draws one dot per point of each bag: no small dot over another dot of its bag", {
  tag: "@once",
}, async ({ page }) => {
  await openChart(page);
  const dots = await svgOf(page)
    .locator(".build-dot")
    .evaluateAll((marks) =>
      marks.map((mark) => {
        const { x, y, width, height } = (mark as SVGGraphicsElement).getBBox();
        const centre = [x + width / 2, y + height / 2].map((v) => Math.round(v * 10) / 10);
        return `${mark.closest<SVGElement>("[data-point]")?.dataset.m} ${centre}`;
      }),
    );
  expect(dots.length).toBeGreaterThan(0);
  for (const dot of dots) expect(dot).toMatch(/^[a-z0-9-]+ /);
  expect(new Set(dots).size).toBe(dots.length);
});

/** The captions and the weights up the side, each a round number in the unit shown, on lines from the chart's origin. */
async function expectLinesIn(page: Page, unit: "metric" | "imperial"): Promise<void> {
  const captions = captionsIn(unit === "metric" ? "g/L" : "L/lb");
  const weights =
    unit === "metric" ? ["0", "100", "200", "300", "400", "500"] : ["0", "0.25", "0.5", "0.75", "1", "1.25"];
  const svg = svgOf(page);
  await expect(svg.locator("text").first()).toHaveText(unit === "metric" ? "g" : "lb");
  await expect(svg).toHaveAttribute("aria-busy", "false");
  await expect(svg.locator("text").filter({ hasText: /g\/L|L\/lb/ })).toHaveText(captions);
  const side = svg.locator('text[text-anchor="end"][x="36"]');
  expect((await side.allTextContents()).slice(1)).toEqual(weights);
  const lines = await svg.evaluate((root) => {
    const plot = root.querySelector<SVGRectElement>("clipPath rect")?.getBBox();
    if (!plot) throw Error("missing plot");
    // Each weight's label sits 4 px under its grid line.
    const ticks = [...root.querySelectorAll('text[text-anchor="end"][x="36"]')].slice(1);
    const height = (i: number) => Number(ticks[i]?.getAttribute("y")) - 4;
    const litre = [...root.querySelectorAll('text[text-anchor="middle"]')].find((t) => t.textContent === "1");
    const perLitre = Number(litre?.getAttribute("x")) - plot.x;
    return [...root.querySelectorAll(".ray")].map((ray) => {
      const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = (ray.getAttribute("d") ?? "").slice(1).split(/[ L]/).map(Number);
      return {
        start: [x1 - plot.x, y1 - plot.y - plot.height],
        // Weight in the unit's first step for each litre.
        slope: ((y1 - y2) / (height(0) - height(1)) / (x2 - x1)) * perLitre,
      };
    });
  });
  expect(lines).toHaveLength(captions.length);
  for (const [i, { start, slope }] of lines.entries()) {
    for (const off of start) expect(Math.abs(off), `${captions[i]} starts at the origin`).toBeLessThan(0.01);
    const rate = Number.parseInt(captions[i] ?? "", 10);
    expect(unit === "metric" ? slope * 100 : 1 / (slope * 0.25), `${captions[i]}`).toBeCloseTo(rate, 3);
  }
}

test("pressing Imperial draws each line at its round L/lb rate and Metric draws it back (F-3, F-4)", {
  tag: "@light",
}, async ({ page }) => {
  await openChart(page);
  await expectLinesIn(page, "metric");
  await page.locator('[data-units-set="imperial"]').click();
  await expectLinesIn(page, "imperial");
  await page.locator('[data-units-set="metric"]').click();
  await expectLinesIn(page, "metric");
});

test("with reduced motion the switch is instant", { tag: "@light" }, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openChart(page);
  await page.evaluate(() => {
    const started = document.documentElement.dataset;
    for (const type of ["transitionrun", "animationstart"])
      document.querySelector("#vplot")?.addEventListener(type, () => {
        started.moved = type;
      });
  });
  await page.locator('[data-units-set="imperial"]').click();
  await expectLinesIn(page, "imperial");
  expect(await page.locator("html").getAttribute("data-moved")).toBeNull();
});

test("a page loaded in imperial draws its chart in imperial", { tag: "@light" }, async ({ page }) => {
  await gotoReady(page, LISTING);
  await page.locator('[data-units-set="imperial"]').click();
  await page.reload();
  await page.locator("#vplot").scrollIntoViewIfNeeded();
  await expectLinesIn(page, "imperial");
});

// The chart uses content-visibility: auto; scroll it into view and wait a frame so transitions start.
async function showChart(page: Page): Promise<void> {
  await page.locator("#map").scrollIntoViewIfNeeded();
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

const settle = async (page: Page) => {
  await showChart(page);
  // Checked on every frame, not through `finished`: Chromium settles that promise only when it draws a frame, and a
  // page at rest may never draw one.
  await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== "running"));
};

for (const route of [LISTING, "/backpacks", "/backpacks/uhmwpe", "/slings"]) {
  test(`${route} keeps every full bag name clear of marks, and its lines unbroken`, async ({ page, isMobile }) => {
    await page.setViewportSize(isMobile ? { width: 390, height: 844 } : { width: 1280, height: 800 });
    // A list split into pages shows some of its bags on each, takes a shared filter as it loads and charts them all.
    const split = await paged(page.request, route);
    const { length: total } = await chartedBags(page.request, route);
    const filter = route === LISTING ? "?fabric=uhmwpe" : route === "/slings" ? "?type=sling" : "?volume=20-24";
    await gotoReady(page, route + filter);
    // The shared filter replaces cards. Wait for it before reading card names across two browser calls.
    if (split || route === "/slings") {
      await showChart(page);
      await expect(page.locator("#vplot [data-dim]").first()).toBeAttached();
    }
    await page.evaluate(() => document.fonts.ready);
    const check = async () => {
      await settle(page);
      // The chart may name a bag differently from its card (`chartName`), and adds a volume that is our own estimate.
      const cards = await page
        .locator(".cards .card")
        .evaluateAll((all) => all.map((card) => [card.id, card.querySelector(".card-link")?.textContent?.trim()]));
      const given = {
        total,
        names: Object.fromEntries(
          cards.map(([id = "", name]) => {
            const slug = id.replace(/^bag-/, "");
            const build = exportedModels()
              .find((m) => m.slug === slug)
              ?.builds.find((b) => b.capacityEstimated);
            const volume = build?.capacityLitres ? [markEstimate(formatCapacity(build.capacityLitres), true)] : [];
            return [id, name && [chartName({ slug, name }), ...volume].join(", ")];
          }),
        ),
      };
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
            if (names.some((other) => other !== line && overlap(r, box(other)))) problems.push(`label overlap ${name}`);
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
    };
    await check();
    await page.locator('[data-units-set="imperial"]').click();
    await check();
    if (!split && route !== "/slings")
      await page.getByRole("button", { name: "Apply shared filters and sort" }).click();
    await expect(page.locator("#vplot [data-dim]").first()).toBeAttached();
    await check();
    await page.locator('[data-units-set="metric"]').click();
    await check();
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
