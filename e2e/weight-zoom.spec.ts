import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { gotoReady, watch } from "./ready.ts";

const LIST = "/backpacks";

async function openChart(page: Page, path = `${LIST}#map`) {
  await gotoReady(page, path);
  const plot = page.locator("#vplot");
  await plot.scrollIntoViewIfNeeded();
  await plot.locator("[data-point]").first().waitFor();
  return { plot, svg: plot.locator("svg.chart"), pick: plot.locator("select") };
}

/** The litres and weights on the axes, once the drawing has settled: names come back after a movement's last frame. */
async function axes(svg: Locator) {
  let last = "";
  await expect
    .poll(async () => {
      const now = await svg.evaluate((el) => el.innerHTML);
      const same = now === last;
      last = now;
      return same;
    })
    .toBe(true);
  return svg.evaluate((el) => {
    const texts = [...(el.querySelector("g")?.querySelectorAll("text") ?? [])].slice(2);
    const read = (end: boolean) =>
      texts.filter((t) => (t.getAttribute("text-anchor") === "end") === end).map((t) => Number(t.textContent));
    return { litres: read(false), weights: read(true) };
  });
}
const width = (values: number[]) => Math.max(...values) - Math.min(...values);
const zoomedIn = (now: Awaited<ReturnType<typeof axes>>, before: Awaited<ReturnType<typeof axes>>) => {
  expect(width(now.litres)).toBeLessThan(width(before.litres));
  expect(width(now.weights)).toBeLessThan(width(before.weights));
};
/** An empty place in the plot that is on screen, away from every mark and name. */
const emptySpot = (svg: Locator) =>
  svg.evaluate((el) => {
    const r = el.getBoundingClientRect();
    // Closer together than the smallest mark is wide, so none slips between them.
    const around = [-24, -18, -12, -6, 0, 6, 12, 18, 24];
    for (let y = Math.max(r.top, 0) + 120; y < Math.min(r.bottom, innerHeight) - 120; y += 9)
      for (let x = r.left + 80; x < r.right - 60; x += 9) {
        const near = around.flatMap((a) => around.map((b) => document.elementFromPoint(x + a, y + b)));
        if (near.every((n) => n?.closest("svg") === el && !n.closest("[data-point]"))) return { x, y };
      }
    throw Error("no empty place");
  });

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
  const { x, y } = await emptySpot(svg);
  const wheel = async (key: string) => {
    await page.mouse.move(x, y);
    await page.keyboard.down(key);
    await page.mouse.wheel(0, -100);
    await page.keyboard.up(key);
  };
  const ways: [name: string, zoom: () => Promise<void>, back: () => Promise<void>][] = [
    ["button", () => plot.getByRole("button", { name: "Zoom in" }).click(), () => reset.click()],
    ["key", () => svg.press("+"), () => svg.press("0")],
    ["Ctrl and wheel", () => wheel("Control"), () => reset.click()],
    ["Cmd and wheel", () => wheel("Meta"), () => plot.getByRole("button", { name: "Zoom out" }).click()],
    ["double click", () => page.mouse.dblclick(x, y), () => svg.press("0")],
  ];
  for (const [name, zoom, back] of ways)
    await test.step(name, async () => {
      await zoom();
      expect(await svg.evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0);
      zoomedIn(await axes(svg), whole);
      await expect(reset).toHaveAttribute("aria-disabled", "false");
      await back();
      expect(await axes(svg)).toEqual(whole);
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

test("a drag and the arrow keys pan a zoomed chart, and a drag picks no bag", { tag: "@once" }, async ({ page }) => {
  const { svg, pick } = await openChart(page);
  // The whole chart leaves the arrow keys to the page.
  await svg.focus();
  const top = await page.evaluate(() => scrollY);
  await svg.press("ArrowDown");
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(top);
  await svg.press("+");
  await svg.press("+");
  let before = await axes(svg);
  const still = await page.evaluate(() => scrollY);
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
  expect(await page.evaluate(() => scrollY)).toBe(still);
  // A mark in the middle of the part on screen, so the chart has room to move and the pointer stays on it.
  const from = await svg.evaluate((el) => {
    const r = el.getBoundingClientRect(),
      middle = { x: r.x + r.width / 2, y: innerHeight / 2 };
    const marks = [...el.querySelectorAll<SVGElement>("[data-point]")].flatMap((g) => {
      const b = g.querySelector(".build-dot")?.getBoundingClientRect();
      return b ? [{ id: g.dataset.point, x: b.x + b.width / 2, y: b.y + b.height / 2 }] : [];
    });
    const off = (m: { x: number; y: number }) => Math.hypot(m.x - middle.x, m.y - middle.y);
    return marks.reduce((a, b) => (off(b) < off(a) ? b : a));
  });
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x - 90, from.y - 60, { steps: 6 });
  await page.mouse.up();
  await axes(svg);
  const moved = await svg.locator(`[data-point="${from.id}"] .build-dot`).first().boundingBox();
  if (!moved) throw Error("missing mark");
  expect(Math.abs(moved.x + moved.width / 2 - (from.x - 90))).toBeLessThan(1);
  expect(Math.abs(moved.y + moved.height / 2 - (from.y - 60))).toBeLessThan(1);
  await expect(pick).toHaveValue("-1");
});

test("on a phone one finger scrolls the page past the whole chart, a pinch or double tap zooms, and Reset frees the page", {
  tag: "@phone-light",
}, async ({ page }) => {
  const { plot, svg } = await openChart(page);
  const place = () => svg.evaluate((el) => scrollTo(0, scrollY + el.getBoundingClientRect().top - 60));
  await place();
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: string, ...points: [x: number, y: number][]) =>
    cdp.send("Input.dispatchTouchEvent", {
      type: type as "touchStart",
      touchPoints: points.map(([x, y], id) => ({ x, y, id })),
    });
  const swipe = async (dy: number) => {
    await touch("touchStart", [200, 500]);
    for (let i = 1; i <= 8; i++) await touch("touchMove", [200, 500 + (dy * i) / 8]);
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

  // The same part of the chart is under the fingers however far the swipe carried the page.
  await place();
  top = await scroll();
  await touch("touchStart", [180, 380], [220, 420]);
  for (let i = 1; i <= 8; i++) await touch("touchMove", [180 - 9 * i, 380 - 9 * i], [220 + 9 * i, 420 + 9 * i]);
  await touch("touchEnd");
  const pinched = await axes(svg);
  zoomedIn(pinched, whole);
  expect(await page.evaluate(() => visualViewport?.scale)).toBe(1);
  await swipe(-200);
  expect((await axes(svg)).weights[0]).toBeLessThan(pinched.weights[0] ?? 0);
  expect(await scroll()).toBe(top);

  // Reset stays on screen wherever the page is stopped over the chart.
  const reset = plot.getByRole("button", { name: "Reset zoom" });
  await expect(reset).toBeInViewport({ ratio: 1 });
  await reset.tap();
  expect(await axes(svg)).toEqual(whole);
  // A redraw while a finger is down takes the mark under it away, and with it the news that the finger lifted.
  const mark = await svg.evaluate((el) => {
    for (const dot of el.querySelectorAll(".build-dot")) {
      const b = dot.getBoundingClientRect(),
        spot = [b.x + b.width / 2, b.y + b.height / 2] as const;
      if (spot[1] > 200 && spot[1] < 500 && document.elementFromPoint(...spot) === dot) return spot;
    }
    throw Error("no mark on screen");
  });
  await touch("touchStart", [...mark]);
  await page.evaluate(() => {
    document.documentElement.dataset.units = "imperial";
  });
  await expect(svg.locator("text").first()).toHaveText("lb");
  await touch("touchEnd");
  await page.evaluate(() => {
    document.documentElement.dataset.units = "metric";
  });
  await expect(svg.locator("text").first()).toHaveText("g");

  await swipe(-150);
  expect(await scroll()).toBeGreaterThan(top + 80);
  expect(await axes(svg)).toEqual(whole);
  const { x, y } = await emptySpot(svg);
  // Sent together: on a busy machine a second `tap` can come too late to be a double tap.
  await Promise.all([touch("touchStart", [x, y]), touch("touchEnd"), touch("touchStart", [x, y]), touch("touchEnd")]);
  zoomedIn(await axes(svg), whole);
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
  expect(Math.min(...close.litres)).toBeGreaterThanOrEqual(16);
  expect(Math.max(...close.litres)).toBeLessThanOrEqual(28);
  await expect(active).toHaveCount(total);
  await expect(plot.locator('[aria-live="polite"].sr-only')).toHaveText(
    new RegExp(`^Bags in view: ${total}, from \\d+(\\.\\d)? to \\d+(\\.\\d)? L$`),
  );

  await page.locator('[data-units-set="imperial"]').click();
  await expect(svg.locator("text").first()).toHaveText("lb");
  expect((await axes(svg)).litres).toEqual(close.litres);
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
  const found = await axes(svg);
  expect(Math.min(...found.litres)).toBeLessThan(36);
  expect(Math.max(...found.litres)).toBeGreaterThan(36);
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
  const { plot, svg, pick } = await openChart(page);
  const compare = plot.getByRole("button", { name: "Compare" });
  const listed = plot.getByRole("button", { name: /^Remove / });
  await expect(compare).toHaveAttribute("aria-disabled", "true");
  const options = await pick.locator("option").evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
  const six = [3, 10, 17, 24, 31, 38].map((i) => options[i] ?? "");
  for (const [i, id] of six.slice(0, 5).entries()) {
    await pick.selectOption(id);
    const details = await plot.locator("output").textContent();
    await compare.click();
    await expect(listed).toHaveCount(i + 1);
    await expect(listed.last()).toHaveText(`× ${details}`);
    await expect(pick).toHaveValue("-1");
  }
  await expect(plot.locator('[aria-live="polite"].sr-only')).toHaveText("Bags compared: 5");
  const hot = () => svg.locator(".hot").evaluateAll((marks) => marks.map((m) => (m as SVGElement).dataset.point ?? ""));
  const five = new Set(six.slice(0, 5));
  expect(new Set(await hot())).toEqual(five);
  await expect(svg.locator(".hot:has(text)")).toHaveCount(5);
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

test("a zoomed comparison shows its focus and passes axe", async ({ page }) => {
  const { plot, svg, pick } = await openChart(page);
  for (const index of [2, 9]) {
    await pick.selectOption({ index });
    await plot.getByRole("button", { name: "Compare" }).click();
  }
  await plot.getByRole("button", { name: "Zoom in" }).focus();
  await page.keyboard.press("Enter");
  await axes(svg);
  for (const name of ["Reset zoom", "Zoom to these", "Compare"]) {
    await page.keyboard.press("Tab");
    await expect(plot.getByRole("button", { name })).toBeFocused();
  }
  await page.keyboard.press("Tab");
  await expect(svg).toBeFocused();
  expect(await svg.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("solid");
  const { violations } = await new AxeBuilder({ page }).include("#vplot").analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
});
