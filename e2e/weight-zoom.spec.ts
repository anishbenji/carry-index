import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { inBand, listedBags } from "./charted-bags.ts";
import { still } from "./placed.ts";
import { gotoReady, watch } from "./ready.ts";

const LIST = "/backpacks";
const LISTS = [LIST, "/backpacks/uhmwpe", "/slings"];

async function openChart(page: Page, path = `${LIST}#map`) {
  await gotoReady(page, path);
  // A numbered list puts itself back at `#map` as it starts, which would undo this scroll.
  await expect(page.locator("[data-facets]:not([data-ready])")).toHaveCount(0);
  const plot = page.locator("#vplot");
  await plot.scrollIntoViewIfNeeded();
  await plot.locator("[data-point]").first().waitFor();
  return { plot, svg: plot.locator("svg.chart"), pick: plot.locator("select") };
}

/** The litres and weights on the axes, once the drawing has settled: names come back after a movement's last frame. */
async function axes(svg: Locator) {
  await expect(svg).toHaveAttribute("aria-busy", "false");
  return svg.evaluate((el) => {
    const texts = [...(el.querySelector("g")?.querySelectorAll("text") ?? [])].slice(2);
    const read = (end: boolean) =>
      texts.filter((t) => (t.getAttribute("text-anchor") === "end") === end).map((t) => Number(t.textContent));
    return { litres: read(false), weights: read(true) };
  });
}
/** How far down the chart the label of `weight` is. */
const labelTop = (svg: Locator, weight = Number.NaN) =>
  svg.evaluate((el, weight) => {
    const texts = [...(el.querySelector("g")?.querySelectorAll('text[text-anchor="end"]') ?? [])];
    const label = texts.find((t) => t.textContent === String(weight));
    if (!label) throw Error(`no label for ${weight} g`);
    return label.getBoundingClientRect().top - el.getBoundingClientRect().top;
  }, weight);
const width = (values: number[]) => Math.max(...values) - Math.min(...values);
type Axes = Awaited<ReturnType<typeof axes>>;
/** The axes once both have closed in from `before`: a wheel or a tap can reach the page after the call that sent it. */
async function zoomedIn(svg: Locator, before: Axes) {
  await expect.poll(async () => width((await axes(svg)).litres)).toBeLessThan(width(before.litres));
  const now = await axes(svg);
  expect(width(now.weights)).toBeLessThan(width(before.weights));
  return now;
}
/** Counts every change to the chart, its controls and what they announce. */
const changes = (plot: Locator) =>
  plot.evaluateHandle((el) => {
    const seen = { count: 0 };
    new MutationObserver((list) => {
      seen.count += list.length;
    }).observe(el, { subtree: true, childList: true, characterData: true, attributes: true });
    return seen;
  });
const twoFrames = (page: Page) =>
  page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
/** A bare place in the plot that is on screen, away from every mark and name, with room to drag from it. */
const emptySpot = (svg: Locator) =>
  svg.evaluate((el) => {
    const r = el.getBoundingClientRect();
    // Closer together than the smallest mark is wide, so none slips between them.
    const around = [-24, -18, -12, -6, 0, 6, 12, 18, 24];
    for (let y = Math.max(r.top, 0) + 120; y < Math.min(r.bottom, innerHeight) - 120; y += 9)
      for (let x = r.left + 100; x < r.right - 60; x += 9) {
        const near = around.flatMap((a) => around.map((b) => document.elementFromPoint(x + a, y + b)));
        if (document.elementFromPoint(x, y) !== el) continue;
        if (near.every((n) => n?.closest("svg") === el && !n.closest("[data-point]"))) return { x, y };
      }
    throw Error("no empty place");
  });
type Place = [x: number, y: number];
/** Puts fingers on the screen. Each call lists all that are down, and one left out has been lifted. */
async function fingers(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  return (type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel", ...points: Place[]) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
}
type Pair = readonly [Place, Place];
/** Lands two fingers one after the other and moves both, leaving them down. */
async function glide(touch: Awaited<ReturnType<typeof fingers>>, from: Pair, to: Pair) {
  await touch("touchStart", from[0]);
  await touch("touchStart", ...from);
  const along = (i: 0 | 1, part: number): Place => [
    from[i][0] + (to[i][0] - from[i][0]) * part,
    from[i][1] + (to[i][1] - from[i][1]) * part,
  ];
  for (let step = 1; step <= 8; step++) await touch("touchMove", along(0, step / 8), along(1, step / 8));
}

test("buttons, keys, Ctrl or Cmd with the wheel and a double click zoom, and Reset or 0 shows the whole chart", {
  tag: "@once",
}, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const errors = await watch(page);
  const { plot, svg } = await openChart(page);
  const reset = plot.getByRole("button", { name: "Reset zoom" });
  const whole = await axes(svg);
  const drawing = await svg.innerHTML();
  await expect(reset).toHaveAttribute("aria-disabled", "true");
  // Found again for each use: pressing a key on the chart scrolls it into view, which can put a mark under an old spot.
  const wheel = async (key: string) => {
    const { x, y } = await emptySpot(svg);
    await page.mouse.move(x, y);
    await page.keyboard.down(key);
    await page.mouse.wheel(0, -100);
    await page.keyboard.up(key);
  };
  const doubleClick = async () => {
    const { x, y } = await emptySpot(svg);
    await page.mouse.dblclick(x, y);
  };
  const ways: [name: string, zoom: () => Promise<void>, back: () => Promise<void>][] = [
    ["button", () => plot.getByRole("button", { name: "Zoom in" }).click(), () => reset.click()],
    ["key", () => svg.press("+"), () => svg.press("0")],
    ["Ctrl and wheel", () => wheel("Control"), () => reset.click()],
    ["Cmd and wheel", () => wheel("Meta"), () => plot.getByRole("button", { name: "Zoom out" }).click()],
    ["double click", doubleClick, () => svg.press("0")],
  ];
  for (const [name, zoom, back] of ways)
    await test.step(name, async () => {
      await zoom();
      expect(await svg.evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0);
      await zoomedIn(svg, whole);
      await expect(reset).toHaveAttribute("aria-disabled", "false");
      await back();
      await expect.poll(() => axes(svg)).toEqual(whole);
      expect(await svg.innerHTML()).toBe(drawing);
    });
  expect(errors).toEqual([]);
});

test("a plain wheel scrolls the page over the whole chart and over a zoomed one", { tag: "@once" }, async ({
  page,
}) => {
  const { plot, svg } = await openChart(page);
  for (const zoomed of [false, true]) {
    if (zoomed) await plot.getByRole("button", { name: "Zoom in" }).click();
    const before = await axes(svg);
    const { x, y } = await emptySpot(svg);
    await page.mouse.move(x, y);
    const top = await page.evaluate(() => scrollY);
    await page.mouse.wheel(0, 120);
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(top + 120);
    expect(await axes(svg)).toEqual(before);
  }
});

test("a dimmed button changes and announces nothing, and + dims at the closest zoom", { tag: "@once" }, async ({
  page,
}) => {
  const { plot, svg } = await openChart(page);
  const button = (name: string) => plot.getByRole("button", { name, exact: true });
  /** Presses a dimmed button, which Playwright would otherwise wait on. */
  const press = async (names: string[]) => {
    await axes(svg);
    const seen = await changes(plot);
    // A scroll that ends late reaches the chart here too, and must not write to it either.
    await page.evaluate(() => scrollBy(0, 1));
    for (const name of names) {
      await expect(button(name)).toHaveAttribute("aria-disabled", "true");
      await button(name).click({ force: true });
    }
    await twoFrames(page);
    expect(await seen.evaluate((s) => s.count)).toBe(0);
  };
  await press(["Zoom out", "Reset zoom", "Zoom to these", "Add to compare"]);
  // 1.5 to the 7th is the first step past 16.
  for (let i = 0; i < 7; i++) {
    await expect(button("Zoom in")).toHaveAttribute("aria-disabled", "false");
    await button("Zoom in").click();
    await axes(svg);
  }
  await press(["Zoom in"]);
});

for (const list of LISTS)
  test(`a click beside the plot of ${list} picks no bag, though one lies there out of view`, { tag: "@once" }, async ({
    page,
  }) => {
    const { plot, svg, pick } = await openChart(page, `${list}#map`);
    // The bag with the longest range: its lightest build can go below the plot while the rest stays in it.
    const id = await svg.evaluate((el) => {
      const tall = (g: Element) => g.querySelector(".range-bar")?.getBoundingClientRect().height ?? 0;
      return [...el.querySelectorAll<SVGElement>("[data-point]")].reduce((a, b) => (tall(b) > tall(a) ? b : a)).dataset
        .point;
    });
    await pick.selectOption(id ?? "");
    await plot.getByRole("button", { name: "Zoom to these" }).click();
    await axes(svg);
    await svg.evaluate((el) => el.scrollIntoView({ block: "end" }));
    const range = svg.locator(`[data-point="${id}"] .range-bar`);
    const ends = async () => {
      const [chart, bar] = [await svg.boundingBox(), await range.boundingBox()];
      if (!chart || !bar) throw Error("missing range");
      return { x: bar.x + bar.width / 2, top: bar.y, bottom: bar.y + bar.height, floor: chart.y + chart.height - 35 };
    };
    const was = await ends();
    const from = await emptySpot(svg);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x, from.y + was.floor + 9 - was.bottom, { steps: 4 });
    await page.mouse.up();
    await axes(svg);
    const now = await ends();
    expect(now.bottom - now.floor).toBeGreaterThan(5);
    await pick.selectOption("-1");
    await page.mouse.click(now.x, now.floor + 6);
    await expect(pick).toHaveValue("-1");
    await page.mouse.click(now.x, now.floor - 20);
    await expect(pick).not.toHaveValue("-1");
  });

test("a mouse let go outside the chart no longer moves it", { tag: "@once" }, async ({ page }) => {
  const errors = await watch(page);
  const { plot, svg } = await openChart(page);
  await plot.getByRole("button", { name: "Zoom in" }).click();
  const before = await axes(svg);
  const { x, y } = await emptySpot(svg);
  const left = (await svg.boundingBox())?.x ?? 0;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(left - 20, y);
  await page.mouse.up();
  await page.mouse.move(x, y, { steps: 5 });
  await page.mouse.move(x + 40, y + 40, { steps: 5 });
  expect(await axes(svg)).toEqual(before);
  // Pressed again outside, as when selecting text, and brought back over the chart.
  await page.mouse.move(left - 20, y);
  await page.mouse.down();
  await page.mouse.move(x + 40, y + 40, { steps: 5 });
  await page.mouse.up();
  expect(await axes(svg)).toEqual(before);
  // A press that opens a menu, which takes the release.
  await svg.dispatchEvent("pointerdown", { pointerId: 1, pointerType: "mouse", clientX: x, clientY: y });
  await page.mouse.move(x, y, { steps: 5 });
  expect(await axes(svg)).toEqual(before);
  expect(errors).toEqual([]);
});

test("a drag and the arrow keys pan a zoomed chart, and a drag leaves the chosen bag chosen", { tag: "@once" }, async ({
  page,
}) => {
  const { svg, pick } = await openChart(page);
  // The whole chart leaves the arrow keys to the page.
  await svg.focus();
  const top = await page.evaluate(() => scrollY);
  await svg.press("ArrowDown");
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(top);
  await svg.press("+");
  await svg.press("+");
  let before = await axes(svg);
  const rest = await page.evaluate(() => scrollY);
  for (const [key, axis, way] of [
    ["ArrowRight", "litres", 1],
    ["ArrowLeft", "litres", -1],
    ["ArrowUp", "weights", 1],
    ["ArrowDown", "weights", -1],
  ] as const) {
    for (let i = 0; i < 4; i++) await svg.press(key);
    const now = await axes(svg);
    expect(Math.sign((now[axis][0] ?? 0) - (before[axis][0] ?? 0)), key).toBe(way);
    before = now;
  }
  expect(await page.evaluate(() => scrollY)).toBe(rest);
  // The bag nearest the middle, so the drag leaves it on the chart.
  const id = await svg.evaluate((el) => {
    const middle = (b: DOMRect) => [b.x + b.width / 2, b.y + b.height / 2] as const;
    const [x, y] = middle(el.getBoundingClientRect());
    const off = (g: Element) => {
      const [a, b] = middle((g.querySelector(".build-dot") ?? g).getBoundingClientRect());
      return Math.hypot(a - x, b - y);
    };
    const marks = [...el.querySelectorAll<SVGElement>("[data-point]")];
    return marks.reduce((a, b) => (off(b) < off(a) ? b : a)).dataset.point ?? "";
  });
  await pick.selectOption(id);
  // The first bag's popup comes a moment later, and on a phone moves the page.
  await expect(page.locator("#vplot .pop")).toBeVisible();
  const mark = svg.locator(`[data-point="${id}"] .build-dot`).first();
  const was = await still(mark);
  const from = await emptySpot(svg);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x - 90, from.y - 60, { steps: 6 });
  await page.mouse.up();
  await axes(svg);
  const now = await mark.boundingBox();
  if (!now) throw Error("missing mark");
  expect(Math.abs(now.x - (was.x - 90))).toBeLessThan(1);
  expect(Math.abs(now.y - (was.y - 60))).toBeLessThan(1);
  await expect(pick).toHaveValue(id);
});

for (const list of LISTS)
  test(`on a phone one finger always scrolls ${list}, and two fingers, two taps or the buttons zoom and move its chart`, {
    tag: "@phone-light",
  }, async ({ page }) => {
    const { plot, svg } = await openChart(page, `${list}#map`);
    const place = () => svg.evaluate((el) => scrollTo(0, scrollY + el.getBoundingClientRect().top - 60));
    await place();
    const touch = await fingers(page);
    const swipe = async (dy: number) => {
      await touch("touchStart", [200, 500]);
      for (let i = 1; i <= 8; i++) await touch("touchMove", [200, 500 + (dy * i) / 8]);
      // Chromium takes a finger that lifts 80 ms or more after its last move as stopped, so the page has no momentum.
      await page.waitForTimeout(100);
      await touch("touchEnd");
    };
    /** How far down the page is, once a swipe's own momentum has ended. */
    const scroll = async () => {
      let last = -1;
      await expect
        .poll(async () => {
          const now = await page.evaluate(() => Math.round(scrollY));
          const still = now === last;
          last = now;
          return still;
        })
        .toBe(true);
      return last;
    };
    const whole = await axes(svg);
    let top = await scroll();
    await swipe(-200);
    expect(await scroll()).toBeGreaterThan(top + 100);
    expect(await axes(svg)).toEqual(whole);

    // One finger starts on a mark near the chart's middle.
    const { x, y } = await svg.evaluate((el) => {
      const middle = (n: Element) => {
        const b = n.getBoundingClientRect();
        return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
      };
      const from = middle(el);
      const off = (n: Element) => Math.hypot(middle(n).x - from.x, middle(n).y - from.y);
      const mark = [...el.querySelectorAll(".build-dot")].reduce((a, b) => (off(b) < off(a) ? b : a));
      scrollBy(0, middle(mark).y - 350);
      return middle(mark);
    });
    top = await scroll();
    await touch("touchStart", [x, y], [x + 40, y + 40]);
    for (let i = 1; i <= 8; i++) await touch("touchMove", [x - 8 * i, y - 8 * i], [x + 40 + 8 * i, y + 40 + 8 * i]);
    await touch("touchEnd");
    // The fingers end 4.2 times as far apart.
    const pinched = await zoomedIn(svg, whole);
    expect(width(pinched.litres)).toBeLessThan(width(whole.litres) / 2.5);
    const lowest = pinched.weights[0];
    const was = await labelTop(svg, lowest);
    await touch("touchStart", [150, 380], [250, 380]);
    for (let i = 1; i <= 8; i++) await touch("touchMove", [150, 380 - 15 * i], [250, 380 - 15 * i]);
    await touch("touchEnd");
    const moved = await axes(svg);
    expect(moved.litres).toEqual(pinched.litres);
    // Labels can be further apart than the fingers move, so a lower one need not come in: the old lowest one moves up.
    expect(moved.weights[0]).toBeLessThanOrEqual(lowest ?? 0);
    expect(await labelTop(svg, lowest)).toBeLessThan(was - 100);
    expect(await page.evaluate(() => visualViewport?.scale)).toBe(1);
    expect(await scroll()).toBe(top);

    await swipe(-200);
    expect(await scroll()).toBeGreaterThan(top + 100);
    expect(await axes(svg)).toEqual(moved);

    // The buttons stay on screen wherever the page is stopped over the chart.
    const button = (name: string) => plot.getByRole("button", { name });
    await expect(button("Reset zoom")).toBeInViewport({ ratio: 1 });
    const chart = await svg.boundingBox();
    await button("Reset zoom").tap();
    await expect.poll(() => axes(svg)).toEqual(whole);
    await expect(button("Move right")).toBeHidden();
    await button("Zoom in").tap();
    await button("Zoom in").tap();
    let before = await axes(svg);
    expect(await svg.boundingBox()).toEqual(chart);
    for (const [way, axis, sign] of [
      ["right", "litres", 1],
      ["left", "litres", -1],
      ["up", "weights", 1],
      ["down", "weights", -1],
    ] as const) {
      const arrow = button(`Move ${way}`);
      await expect(arrow).toBeInViewport({ ratio: 1 });
      const size = await arrow.boundingBox();
      expect(Math.min(size?.width ?? 0, size?.height ?? 0)).toBeGreaterThanOrEqual(24);
      for (let i = 0; i < 3; i++) await arrow.tap();
      const now = await axes(svg);
      expect(Math.sign((now[axis][0] ?? 0) - (before[axis][0] ?? 0)), way).toBe(sign);
      before = now;
    }
    await button("Reset zoom").tap();
    await expect.poll(() => axes(svg)).toEqual(whole);
    // The swipes above leave the page a varying way down, which can take the chart's middle off the screen.
    await place();
    const spot = await emptySpot(svg);
    const tap: Place = [spot.x, spot.y];
    // Sent together: on a busy machine a second `tap` can come too late to be a double tap.
    await Promise.all([touch("touchStart", tap), touch("touchEnd"), touch("touchStart", tap), touch("touchEnd")]);
    await zoomedIn(svg, whole);
  });

test("on a phone a pinch counts only fingers on the chart, picks no bag, and ends when it is cancelled", {
  tag: "@phone-light",
}, async ({ page }) => {
  const { plot, svg, pick } = await openChart(page);
  await svg.evaluate((el) => scrollTo(0, scrollY + el.getBoundingClientRect().top - 100));
  const touch = await fingers(page);
  const whole = await axes(svg);
  const reset = plot.getByRole("button", { name: "Reset zoom" });
  const stretch = () => svg.evaluate((el) => el.style.scale);
  /** Two places on screen that a finger can start on, the first over `kind`, far enough apart to pinch. */
  const pair = (kind: ".build-dot" | "text") =>
    svg.evaluate((el, first) => {
      const over = (selector: string) =>
        [...el.querySelectorAll(`[data-point] ${selector}`)].flatMap((n): Place[] => {
          const { x, y, width: w, height: h } = n.getBoundingClientRect();
          const at: Place = [x + w / 2, y + h / 2];
          return at[1] > 200 && at[1] < innerHeight - 100 && document.elementFromPoint(...at) === n ? [at] : [];
        });
      for (const a of over(first))
        for (const b of over(".build-dot")) {
          const gap = Math.hypot(a[0] - b[0], a[1] - b[1]);
          if (gap > 80 && gap < 160) return [a, b] as const;
        }
      throw Error("no two places");
    }, kind);
  /** Moves each finger 40 px away from the other. */
  const spread = async (a: Place, b: Place) => {
    const gap = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [x, y] = [(40 * (b[0] - a[0])) / gap, (40 * (b[1] - a[1])) / gap];
    const ends: Pair = [
      [a[0] - x, a[1] - y],
      [b[0] + x, b[1] + y],
    ];
    await glide(touch, [a, b], ends);
    return ends;
  };

  await test.step("one finger on the buttons and one on the chart", async () => {
    const box = await plot.getByRole("button", { name: "Zoom out" }).boundingBox();
    if (!box) throw Error("no button");
    const [, mark] = await pair(".build-dot");
    await spread([box.x + box.width / 2, box.y + box.height / 2], mark);
    expect(await stretch()).toBe("");
    await touch("touchEnd");
    expect(await axes(svg)).toEqual(whole);
  });

  for (const kind of [".build-dot", "text"] as const)
    await test.step(`fingers that start on ${kind} and a mark, lifted one by one`, async () => {
      const marks = await svg.locator("[data-point]").elementHandles();
      const [end] = await spread(...(await pair(kind)));
      expect(Number.parseFloat(await stretch())).toBeGreaterThan(1.4);
      await expect(svg).toHaveAttribute("aria-busy", "true");
      // A phone stops sending a finger's moves once what it started on has gone.
      for (const mark of marks) expect(await mark.evaluate((n) => n.isConnected)).toBe(true);
      await touch("touchMove", end);
      await touch("touchEnd");
      await zoomedIn(svg, whole);
      expect(await stretch()).toBe("");
      await expect(pick).toHaveValue("-1");
      await reset.tap();
      await expect.poll(() => axes(svg)).toEqual(whole);
    });

  await test.step("a cancelled pinch", async () => {
    const [a, b] = await pair(".build-dot");
    await spread(a, b);
    await touch("touchCancel");
    const zoomed = await zoomedIn(svg, whole);
    expect(await stretch()).toBe("");
    const top = await page.evaluate(() => scrollY);
    await touch("touchStart", b);
    for (let i = 1; i <= 8; i++) await touch("touchMove", [b[0], b[1] - 20 * i]);
    await touch("touchEnd");
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(top + 80);
    expect(await axes(svg)).toEqual(zoomed);
    // The page glides on after the finger lifts, and a tap on a gliding page can stop it instead of pressing.
    const moving = () =>
      page.evaluate(() => {
        const from = scrollY;
        return new Promise((done) => setTimeout(() => done(scrollY - from), 100));
      });
    await expect.poll(moving).toBe(0);
    await reset.tap();
    await expect.poll(() => axes(svg)).toEqual(whole);
  });

  // Safari gives the text itself, not its element, as what a finger on a name touched.
  await svg.evaluate((el) => {
    const target = el.querySelector("[data-point] text")?.firstChild;
    if (!target) throw Error("no name");
    const send = (type: string, ...ys: number[]) =>
      target.dispatchEvent(
        new TouchEvent(type, {
          bubbles: true,
          cancelable: true,
          touches: ys.map((clientY, identifier) => new Touch({ identifier, target, clientX: 200, clientY })),
        }),
      );
    send("touchstart", 300, 400);
    send("touchmove", 250, 450);
    send("touchend");
  });
  await zoomedIn(svg, whole);
});

test("on a phone a pinch stops at the chart's limits, and nothing jumps when the fingers lift", {
  tag: "@phone-light",
}, async ({ page }) => {
  const { plot, svg, pick } = await openChart(page);
  await svg.evaluate((el) => scrollTo(0, scrollY + el.getBoundingClientRect().top - 100));
  const touch = await fingers(page);
  const whole = await axes(svg);
  const box = await svg.boundingBox();
  /** The middle of each mark by its bag, for those on the plot. */
  const marks = () =>
    svg.evaluate((el) => {
      const r = el.parentElement?.getBoundingClientRect() ?? new DOMRect();
      return Object.fromEntries(
        [...el.querySelectorAll<SVGElement>("[data-point]")].flatMap((g): [string, Place][] => {
          const b = g.querySelector(".build-dot")?.getBoundingClientRect() ?? new DOMRect();
          const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
          const inside = x > r.x + 43 && x < r.right - 17 && y > r.y + 25 && y < r.bottom - 35;
          return inside ? [[g.dataset.point ?? "", [x, y]]] : [];
        }),
      );
    });
  /** Lifts the fingers and says how far that moved any mark. */
  const jump = async () => {
    const before = await marks();
    await touch("touchEnd");
    await axes(svg);
    const after = await marks();
    const moved = Object.entries(before).flatMap(([id, [x, y]]) => {
      const now = after[id];
      return now ? [Math.hypot(now[0] - x, now[1] - y)] : [];
    });
    return moved.length ? Math.max(...moved) : Infinity;
  };

  await test.step("pinched in, and moved, at the whole chart", async () => {
    for (const to of [
      [
        [170, 390],
        [210, 390],
      ],
      [
        [110, 540],
        [270, 540],
      ],
    ] satisfies Pair[]) {
      await glide(
        touch,
        [
          [110, 390],
          [270, 390],
        ],
        to,
      );
      expect(await svg.boundingBox()).toEqual(box);
      expect(await jump()).toBeLessThan(1);
      expect(await axes(svg)).toEqual(whole);
    }
  });

  await test.step("moved past the left edge", async () => {
    for (let i = 0; i < 2; i++) await plot.getByRole("button", { name: "Zoom in" }).tap();
    const zoomed = await axes(svg);
    for (let i = 0; i < 2; i++) {
      await glide(
        touch,
        [
          [80, 390],
          [160, 390],
        ],
        [
          [220, 390],
          [300, 390],
        ],
      );
      expect(await jump()).toBeLessThan(1);
    }
    const edge = Math.min(...(await axes(svg)).litres);
    expect(edge).toBeLessThan(Math.min(...zoomed.litres));
    expect(edge).toBeLessThanOrEqual(Math.min(...whole.litres));
  });

  await test.step("pinched out past the closest zoom", async () => {
    await plot.getByRole("button", { name: "Reset zoom" }).tap();
    await expect.poll(() => axes(svg)).toEqual(whole);
    // The bag furthest from any other: those at one volume stand 12 px apart, which a pinch stretches until it ends.
    const all = Object.entries(await marks());
    const room = ([id, [x, y]]: [string, Place]) =>
      Math.min(...all.flatMap(([other, [a, b]]) => (other === id ? [] : [Math.hypot(a - x, b - y)])));
    await pick.selectOption(all.reduce((a, b) => (room(b) > room(a) ? b : a))[0]);
    // The first bag's popup comes a moment later, and moves the page.
    await expect(plot.locator(".pop")).toBeVisible();
    await plot.getByRole("button", { name: "Zoom to these" }).tap();
    await axes(svg);
    const at = await still(svg.locator(".hot .build-dot").first());
    const [x, y] = [at.x + at.width / 2, at.y + at.height / 2];
    await glide(
      touch,
      [
        [x - 25, y],
        [x + 25, y],
      ],
      [
        [x - 120, y],
        [x + 120, y],
      ],
    );
    expect(await jump()).toBeLessThan(1);
    await expect(plot.getByRole("button", { name: "Zoom in" })).toHaveAttribute("aria-disabled", "true");
  });
});

test("on a phone the chosen bag's details cover neither the axis nor the focused control beside five compared bags", {
  tag: "@phone-light",
}, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { plot, svg, pick } = await openChart(page);
  for (const index of [3, 10, 17, 24, 31]) {
    await pick.selectOption({ index });
    await plot.locator(".plot-zoom").getByRole("button", { name: "Add to compare" }).tap();
  }
  await expect(plot.getByRole("button", { name: /^Remove / })).toHaveCount(5);
  // The page keeps room at its foot only for details that are there.
  const html = page.locator("html");
  await expect(html).toHaveCSS("scroll-padding-bottom", "auto");
  await pick.selectOption({ index: 5 });
  const details = plot.locator(".pop");
  await expect(details).toBeVisible();
  await expect(details).toHaveCSS("position", "fixed");
  await expect(html).not.toHaveCSS("scroll-padding-bottom", "auto");
  const edge = async () => (await details.boundingBox())?.y ?? 0;
  await svg.evaluate((el) => el.scrollIntoView({ block: "end" }));
  const axis = await svg.locator("text", { hasText: /^L$/ }).boundingBox();
  expect((axis?.y ?? Infinity) + (axis?.height ?? 0)).toBeLessThanOrEqual(await edge());

  // The first control after the chart, left at the foot of the screen, then reached with Tab.
  await plot.evaluate((el) => {
    const next = [...document.querySelectorAll<HTMLElement>("a[href], button, input, select")].find(
      (n) => el.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING && n.checkVisibility() && !el.contains(n),
    );
    if (!next) throw Error("nothing after the chart");
    [...el.querySelectorAll("button")].findLast((b) => b.checkVisibility())?.focus({ preventScroll: true });
    scrollBy(0, next.getBoundingClientRect().bottom - innerHeight + 4);
  });
  await page.keyboard.press("Tab");
  const focused = await page.evaluate(() => {
    const el = document.activeElement;
    return { after: !el?.closest("#vplot"), bottom: el?.getBoundingClientRect().bottom ?? Infinity };
  });
  expect(focused.after).toBe(true);
  await expect(details).toBeVisible();
  await expect(details).toHaveCSS("position", "fixed");
  expect(focused.bottom).toBeLessThanOrEqual(await edge());
  await pick.selectOption("-1");
  await expect(html).toHaveCSS("scroll-padding-bottom", "auto");
});

test("Zoom to these fits the filtered bags, and the zoom outlives a filter or unit change", {
  tag: "@light",
}, async ({ page }) => {
  const { plot, svg } = await openChart(page, `${LIST}?volume=20-24#map`);
  await svg.locator("[data-dim]").first().waitFor();
  const fit = plot.getByRole("button", { name: "Zoom to these" });
  const active = svg.locator("[data-point]:not([data-dim])");
  const total = await active.count();
  await expect(fit).toHaveAttribute("aria-disabled", "false");
  await fit.click();
  const close = await axes(svg);
  // A bag the filter finds by its larger size has its main mark below the band.
  const found = listedBags(LIST).flatMap(({ builds }) =>
    [builds.filter((b) => inBand(b, 20, 25))].filter((m) => m.length),
  );
  const marks = found.flat().flatMap((b) => b.capacityLitres ?? []);
  expect(total).toBe(found.length);
  expect(Math.min(...close.litres)).toBeGreaterThanOrEqual(Math.min(...marks) - 4);
  expect(Math.max(...close.litres)).toBeLessThanOrEqual(28);
  await expect(active).toHaveCount(total);
  await expect(plot.locator('[aria-live="polite"].sr-only')).toHaveText(
    new RegExp(`^Bags in view: ${total}, [\\d.]+ to [\\d.]+ L, \\d+ to \\d+ g$`),
  );

  await page.locator('[data-units-set="imperial"]').click();
  await expect(svg.locator("text").first()).toHaveText("lb");
  const pounds = await axes(svg);
  expect(pounds.litres).toEqual(close.litres);
  const step = (values: number[]) => Math.abs((values[1] ?? 0) - (values[0] ?? 0));
  expect(pounds.weights.length).toBeGreaterThan(3);
  expect(Math.max(...pounds.weights) * 453.59).toBeLessThan(Math.max(...close.weights) + step(close.weights));
  expect(Math.min(...pounds.weights) * 453.59).toBeGreaterThan(Math.min(...close.weights) - step(close.weights));
  await page.locator('[data-units-set="metric"]').click();
  await plot.getByRole("button", { name: "Clear filters" }).click();
  await expect(svg.locator("[data-dim]")).toHaveCount(0);
  expect(await axes(svg)).toEqual(close);
  await expect(fit).toHaveAttribute("aria-disabled", "true");
  // Finding a bag outside the zoomed part brings it into view.
  const outside = (await plot.locator("option", { hasText: "Dragonfly 36L" }).getAttribute("value")) ?? "";
  await expect(svg.locator(`[data-point="${outside}"]`)).toHaveCount(0);
  await plot.locator("select").selectOption(outside);
  await expect(svg.locator(`.hot[data-point="${outside}"]`)).toHaveCount(1);
  const moved = await axes(svg);
  expect(Math.min(...moved.litres)).toBeLessThan(36);
  expect(Math.max(...moved.litres)).toBeGreaterThan(36);
});

/** The room above and below the held bags, between the buttons and the foot of the window or the details over it. */
async function spare(plot: Locator, svg: Locator, bags: number) {
  await axes(svg);
  return plot.evaluate((el, bags) => {
    const rects = (selector: string) =>
      [...el.querySelectorAll(selector)].filter((n) => n.checkVisibility()).map((n) => n.getBoundingClientRect());
    const held = rects("svg.chart .hot");
    const shown = new Set([...el.querySelectorAll("svg.chart .hot")].map((n) => n.getAttribute("data-point")));
    if (shown.size !== bags) throw Error(`${shown.size} of ${bags} bags are on the chart`);
    const [details = { top: innerHeight }] = rects(".pop");
    return {
      above: Math.min(...held.map((r) => r.top)) - Math.max(...rects(".plot-zoom button").map((r) => r.bottom)),
      below: Math.min(details.top, innerHeight) - Math.max(...held.map((r) => r.bottom)),
    };
  }, bags);
}

for (const [bags, indexes] of [
  ["one bag", [4]],
  ["two bags", [4, 30]],
] as const)
  for (const start of [0, 300])
    test(`Zoom to these on a phone ${start} px into the chart shows ${bags} whole, and then leaves the page alone`, {
      tag: "@phone-light",
    }, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 780 });
      const { plot, svg, pick } = await openChart(page);
      for (const index of indexes) {
        await pick.selectOption({ index });
        if (indexes.length > 1) await plot.locator(".plot-zoom").getByRole("button", { name: "Add to compare" }).tap();
        else await expect(plot.locator(".pop")).toBeVisible();
      }
      await svg.evaluate((el, start) => {
        const bar = document.querySelector<HTMLElement>("#vplot .plot-zoom")?.offsetHeight ?? 0;
        scrollBy(0, el.getBoundingClientRect().top - bar + start);
      }, start);
      const fit = plot.getByRole("button", { name: "Zoom to these" });
      await fit.tap();
      const room = await spare(plot, svg, indexes.length);
      expect(room.above).toBeGreaterThanOrEqual(0);
      expect(room.below).toBeGreaterThanOrEqual(0);

      // Bags already in view, with room to spare on both sides.
      await page.evaluate((by) => scrollBy(0, by), (room.below - room.above) / -2);
      const y = await page.evaluate(() => scrollY);
      await fit.tap();
      const after = await spare(plot, svg, indexes.length);
      expect(after.above).toBeGreaterThan(0);
      expect(after.below).toBeGreaterThan(0);
      expect(await page.evaluate(() => scrollY)).toBe(y);
    });

test("zooming in names bags the whole chart has no room to name on a phone", { tag: "@phone-light" }, async ({
  page,
}) => {
  const { plot, svg } = await openChart(page);
  const share = async () => {
    await axes(svg);
    return (await svg.locator("[data-point]:has(text)").count()) / (await svg.locator("[data-point]").count());
  };
  const whole = await share();
  for (let i = 0; i < 3; i++) await plot.getByRole("button", { name: "Zoom in" }).tap();
  expect(await share()).toBeGreaterThan(whole);
});

test("up to five bags stay highlighted and listed in either unit, through filters, until each is removed", {
  tag: "@light",
}, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { plot, svg, pick } = await openChart(page);
  const compare = plot.locator(".plot-zoom").getByRole("button", { name: "Add to compare" });
  const listed = plot.getByRole("button", { name: /^Remove / });
  await expect(compare).toHaveAttribute("aria-disabled", "true");
  // By name, so a new bag never swaps one of them for another whose mark lies on its neighbour's.
  const six = await Promise.all(
    [
      "Able Carry Max Backpack 30L",
      "Aer Day Pack 3",
      "Aer Tech Pack 3",
      "ALPAKA Traverse Backpack 30L",
      "Bellroy Transit Workpack Pro 22L",
      "Cotopaxi Allpa 26L Daypack",
    ].map(async (name) => (await pick.locator("option").getByText(name, { exact: true }).getAttribute("value")) ?? ""),
  );
  for (const [i, id] of six.slice(0, 5).entries()) {
    await pick.selectOption(id);
    // The first bag's popup comes a moment later, and on a phone moves the page.
    await expect(plot.locator(".pop")).toBeVisible();
    const details = await plot.locator("output").textContent();
    const { y } = (await svg.boundingBox()) ?? { y: 0 };
    await compare.click();
    await expect(listed).toHaveCount(i + 1);
    // The list grows above the chart without moving it.
    expect(Math.abs(((await svg.boundingBox())?.y ?? 0) - y)).toBeLessThan(1);
    await expect(listed.last()).toHaveText(`× ${details}`);
    await expect(pick).toHaveValue("-1");
  }
  await expect(plot.locator('[aria-live="polite"].sr-only')).toHaveText("Bags compared: 5");
  const hot = () => svg.locator(".hot").evaluateAll((marks) => marks.map((m) => (m as SVGElement).dataset.point ?? ""));
  const five = new Set(six.slice(0, 5));
  expect(new Set(await hot())).toEqual(five);
  await expect(svg.locator(".hot:has(text)")).toHaveCount(5);
  await pick.selectOption(six[0] ?? "");
  await expect(compare).toHaveCount(0);
  await expect(plot.locator(".plot-zoom").getByRole("button", { name: "Remove", exact: true })).toBeVisible();
  await pick.selectOption(six[5] ?? "");
  await compare.click();
  await expect(listed).toHaveCount(5);
  await expect(plot.locator("output")).toHaveText("Remove a bag to compare another.");

  await expect(listed.first()).toContainText(/\d\sg\b/);
  await page.locator('[data-units-set="imperial"]').click();
  await expect(listed.first()).toContainText(/\d\slb\b/);
  await pick.selectOption("-1");
  await page.evaluate(() => document.querySelector<HTMLElement>("[data-facets-open]")?.click());
  await page.locator('[data-volume="20-24"]').click();
  await expect(svg.locator("[data-dim]").first()).toBeAttached();
  expect(new Set(await hot())).toEqual(five);
  await plot.getByRole("button", { name: "Zoom to these" }).click();
  await axes(svg);
  expect(new Set(await hot())).toEqual(five);

  // Focus moves to the next bag in the list, and to the picker after the last.
  for (const left of [4, 3, 2, 1]) {
    await listed.first().press("Enter");
    await expect(listed).toHaveCount(left);
    await expect(listed.first()).toBeFocused();
  }
  await listed.first().press("Enter");
  await expect(listed).toHaveCount(0);
  await expect(pick).toBeFocused();
  await expect(svg.locator(".hot")).toHaveCount(0);
});

test("the details of a bag with one version show in full on a 320 px phone", { tag: "@once" }, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  // The device's own font stands in when Archivo is late, and can be wider.
  await page.route("**/*.woff2", (route) => route.abort());
  for (const list of LISTS) {
    const { plot, pick } = await openChart(page, `${list}#map`);
    await expect(plot.locator("output")).toHaveText(/nearby bags\.$/);
    const one = await plot
      .locator("[data-point]")
      .evaluateAll((all) => all.find((g) => g.querySelectorAll(".build-dot").length === 1)?.getAttribute("data-point"));
    await pick.selectOption(one ?? "");
    const popup = plot.locator(".pop");
    await expect(popup).toBeVisible();
    const hidden = await popup.evaluate((el) =>
      [el, ...el.querySelectorAll("*")].map((n) => [n.scrollHeight - n.clientHeight, n.scrollWidth - n.clientWidth]),
    );
    expect(
      hidden.flat().filter((px) => px > 0),
      list,
    ).toEqual([]);
  }
});

for (const list of LISTS)
  test(`the line of buttons keeps its height on ${list} as it arrives and as Compare turns to Remove`, {
    tag: "@once",
  }, async ({ page }) => {
    const cdp = await page.context().newCDPSession(page);
    // The line only just breaks at about 354 px. Larger text breaks it on wider screens.
    for (const [width, text] of [
      [320, 16],
      [354, 16],
      [360, 16],
      [368, 16],
      [375, 16],
      [387, 16],
      [390, 16],
      [390, 24],
      [1280, 24],
    ] as const) {
      await page.setViewportSize({ width, height: 900 });
      await cdp.send("Page.setFontSizes", { fontSizes: { standard: text } });
      const gate = Promise.withResolvers<void>();
      await page.route("**/listing-controls-*.js", async (route) => {
        await gate.promise;
        await route.continue();
      });
      // A change of the hash alone would keep the last page.
      await page.goto(`${list}?w=${width}`, { waitUntil: "domcontentloaded" });
      const plot = page.locator("#vplot");
      const height = () =>
        plot.evaluate((el) => {
          const edge = (part: string) => el.querySelector(part)?.getBoundingClientRect() ?? new DOMRect();
          return edge(".chart-wrap").top - edge(".plot-controls").bottom;
        });
      const waiting = await height();
      expect(waiting).toBeGreaterThan(40);
      gate.resolve();
      await plot.scrollIntoViewIfNeeded();
      await plot.locator("[data-point]").first().waitFor();
      expect(await height(), `${width} px`).toBe(waiting);
      // One row on common phones, with a few pixels to spare: Linux's fallback is about as wide as Verdana.
      const oneRow = () =>
        plot.evaluate((el: HTMLElement) =>
          ["", 'Verdana, "DejaVu Sans", sans-serif'].map((font) => {
            el.style.fontFamily = font;
            const buttons = [...el.querySelectorAll(".plot-zoom > button")];
            const all = buttons.map((button) => button.getBoundingClientRect());
            const end = Math.max(...all.map((box) => box.right));
            const room = el.querySelector(".plot-zoom")?.getBoundingClientRect().right ?? 0;
            // The last button may hang over the line's end by its negative margin.
            const over = Number.parseFloat(getComputedStyle(buttons.at(-1) ?? el).marginRight);
            el.style.fontFamily = "";
            return { rows: new Set(all.map((box) => box.top)).size, spare: room - end - over };
          }),
        );
      const fits = async () => {
        if (width < 375 || text !== 16) return;
        for (const { rows, spare } of await oneRow()) {
          expect(rows, `${width} px`).toBe(1);
          expect(spare, `${width} px`).toBeGreaterThan(4);
        }
      };
      await fits();
      const pick = plot.locator("select");
      await pick.selectOption({ index: 3 });
      await plot.locator(".plot-zoom").getByRole("button", { name: "Add to compare" }).press("Enter");
      await pick.selectOption({ index: 3 });
      await expect(plot.locator(".plot-zoom").getByRole("button", { name: "Remove", exact: true })).toBeVisible();
      expect(await height(), `${width} px`).toBe(waiting);
      await fits();
      await page.unroute("**/listing-controls-*.js");
    }
  });

test("a zoomed comparison shows its focus and passes axe", async ({ page }) => {
  const { plot, svg, pick } = await openChart(page);
  for (const index of [2, 9]) {
    await pick.selectOption({ index });
    await plot.locator(".plot-zoom").getByRole("button", { name: "Add to compare" }).click();
  }
  await plot.getByRole("button", { name: "Zoom in" }).focus();
  await page.keyboard.press("Enter");
  await axes(svg);
  for (const name of [
    "Reset zoom",
    "Zoom to these",
    "Add to compare",
    "Move left",
    "Move up",
    "Move down",
    "Move right",
  ]) {
    await page.keyboard.press("Tab");
    const button = plot.locator(".plot-zoom").getByRole("button", { name });
    await expect(button).toBeFocused();
    expect(await button.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("solid");
  }
  await page.keyboard.press("Tab");
  await expect(plot.locator(":focus")).toHaveCount(0);
  const { violations } = await new AxeBuilder({ page }).include("#vplot").analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
});

test.describe("touch axes", () => {
  test.use({ hasTouch: true });
  for (const unit of ["metric", "imperial"] as const)
    for (const end of ["touchend", "touchcancel"] as const)
      test(`a pinch and a two-finger pan keep the scale in the margins and aligned with the plot (${unit}, ${end})`, async ({
        page,
      }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        const { svg } = await openChart(page);
        await page.locator(`[data-units-set="${unit}"]`).click();
        await expect(svg.locator("g").first().locator("text").first()).toHaveText(unit === "metric" ? "g" : "lb");
        await axes(svg);
        const omitted = (await svg.textContent())?.match(/(\d+)–(\d+) L omitted/);
        const { frames, marks, settled } = await svg.evaluate(async (root, end) => {
          const chart = root as SVGSVGElement;
          const target = chart.querySelector(".build-dot");
          if (!target) throw Error("no mark");
          const rect = chart.getBoundingClientRect();
          const send = (type: string, spread = 0, pan = 0) => {
            const touches = [-1, 1].map((side) => ({
              target,
              clientX: rect.x + 160 + pan + side * spread,
              clientY: rect.y + 350 + pan,
            }));
            target.dispatchEvent(
              Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches: spread ? touches : [] }),
            );
          };
          const wrap = chart.closest(".chart-wrap");
          if (!wrap) throw Error("missing chart");
          const read = () =>
            [...wrap.querySelectorAll("svg > g:first-of-type > text")]
              .filter((t) => t.getClientRects().length)
              .map((node) => {
                const text = node as SVGTextElement;
                const point = new DOMPoint(
                  Number(text.getAttribute("x")),
                  Number(text.getAttribute("y")),
                ).matrixTransform(text.getScreenCTM() ?? undefined);
                return {
                  label: text.textContent,
                  x: point.x - rect.x,
                  y: point.y - rect.y,
                  weight: text.getAttribute("text-anchor") === "end",
                };
              });
          const mark = () => {
            const box = target.getBoundingClientRect();
            return { x: box.x + box.width / 2 - rect.x, y: box.y + box.height / 2 - rect.y };
          };
          const marks = [mark()];
          const frames = [read()];
          send("touchstart", 50);
          for (const pan of [0, 40]) {
            send("touchmove", 100, pan);
            await new Promise(requestAnimationFrame);
            marks.push(mark());
            frames.push(read());
          }
          send(end);
          await new Promise(requestAnimationFrame);
          return { frames, marks, settled: read() };
        }, end);
        await axes(svg);
        await expect(page.locator("#vplot .touch-axes > *")).toHaveCount(0);
        expect(await svg.evaluate((el) => [el.style.scale, el.style.translate])).toEqual(["", ""]);
        expect(settled).toEqual(frames.at(-1));
        const whole = frames[0] ?? [];
        for (const [i, frame] of frames.slice(1).entries()) {
          expect(frame.slice(0, 2)).toEqual(whole.slice(0, 2));
          for (const weight of [false, true]) {
            const ticks = (values: typeof whole) => values.slice(2).filter((t) => t.weight === weight);
            const [a, b] = ticks(whole);
            if (!a || !b) throw Error("missing ticks");
            const axis = weight ? "y" : "x",
              margin = weight ? "x" : "y";
            const position = (t: (typeof whole)[number]) => {
              const value = Number(t.label);
              if (weight || !omitted || value <= Number(omitted[1])) return value;
              expect(value).toBeGreaterThanOrEqual(Number(omitted[2]));
              return value - Number(omitted[2]) + Number(omitted[1]) + 2;
            };
            const step = (b[axis] - a[axis]) / (position(b) - position(a));

            expect(ticks(frame).length).toBeGreaterThan(1);
            const original = marks[0],
              moved = marks[i + 1],
              first = ticks(frame)[0];
            if (!original || !moved || !first) throw Error("missing mark or tick");
            // The weight tick's baseline sits four pixels below its grid line.
            const offset = weight ? 4 : 0;
            const distance = original[axis] - (a[axis] - offset);
            expect(moved[axis] - (first[axis] - offset)).toBeCloseTo(
              2 * (distance - (position(first) - position(a)) * step),
              1,
            );
            for (const tick of ticks(frame)) {
              expect(tick[margin]).toBeCloseTo(a[margin], 1);
              const before = a[axis] + (position(tick) - position(a)) * step;
              expect(tick[axis]).toBeCloseTo(2 * before - (weight ? 354 : 160) + 40 * i, 1);
            }
          }
        }
      });
});
