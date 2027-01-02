import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { DEPTH_LABEL_PX, LIST_VIEW_WIDTH, PAGE_VIEW_WIDTH, PHONE_VIEW_WIDTH } from "../apps/web/src/drawing-scale.ts";
import { formatCm } from "../apps/web/src/listing-view.ts";
import { KEEP_DRAWING } from "./launch.ts";
import { SYNTHETIC_PHOTO } from "./photos-fixture.ts";
import { gotoReady, inArchivo, watch } from "./ready.ts";

test.use({ launchOptions: { args: ["--font-render-hinting=none", KEEP_DRAWING] } });

const ROLL = "/bags/example-roll-pack";
const PLAIN = "/bags/example-roll-pack-plain";
const POUCH = "/bags/example-edition-pouch";
/** A pouch without photos, whose limited version is drawn by its front alone. */
const FRONT = "/bags/example-front-pouch";
/** A duffel drawn in two states: a larger volume by its ¾ alone, and worn on the back. */
const DUFFEL = "/bags/example-cinch-duffel";
/** A pack drawn by its side alone at each volume its zips open to. */
const ZIP = "/bags/example-zip-pack";
/** A duffel in two depths whose back is drawn lying down. */
const FLAT = "/bags/example-flat-duffel";
/** A tote with only a front and a back, drawn at a volume of its own, a ¾ alone of it partly rolled and a front alone of it full. */
const FOLD = "/bags/example-fold-tote";
const TYPES: Readonly<Record<string, string>> = {
  ".css": "text/css",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};

let dir = "";
test.beforeAll(() => {
  test.setTimeout(90_000);
  dir = mkdtempSync(join(tmpdir(), "cj-drawing-sets-"));
  const script = fileURLToPath(new URL("../apps/web/test/drawing-sets/build.ts", import.meta.url));
  const built = spawnSync("bun", [script, dir], { encoding: "utf8", timeout: 80_000 });
  if (built.status !== 0) throw new Error(`the made-up site did not build: ${built.stderr}`);
});
test.afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** Serves the made-up site with the policies its build wrote; returns the drawings asked for. */
async function serve(page: Page): Promise<Set<string>> {
  const client = join(dir, "client");
  const sections = readFileSync(join(client, "_headers"), "utf8").split(/^(?=\/)/m);
  const policyOf = (pages: string) => {
    const section = sections.find((block) => block.startsWith(`${pages}\n`));
    const policy = /^ {2}Content-Security-Policy: (.*)$/m.exec(section ?? "")?.[1];
    if (!policy) throw new Error(`no policy for ${pages}`);
    return policy;
  };
  const [bags, others] = [policyOf("/bags/*"), policyOf("/*")];
  const drawings = new Set<string>();
  await page.route("**/*", (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname);
    if (path.startsWith("/photos/")) return route.fulfill({ contentType: "image/svg+xml", body: SYNTHETIC_PHOTO });
    if (path.startsWith("/drawings/")) drawings.add(path.split("/")[2] ?? "");
    const file = join(client, path.slice(1) + (extname(path) ? "" : ".html"));
    if (!existsSync(file)) return route.fulfill({ status: 404, body: "" });
    const headers = { "content-type": TYPES[extname(file)] ?? "application/octet-stream" };
    const html = file.endsWith(".html") && { "content-security-policy": path.startsWith("/bags/") ? bags : others };
    return route.fulfill({ headers: { ...headers, ...html }, body: readFileSync(file) });
  });
  return drawings;
}

const captions = (page: Page) =>
  page.locator(".media > figure").evaluateAll((figures) =>
    figures
      // On a phone a set's own figure has no box: its views are the row's slides.
      .filter((figure) => figure.querySelector(".vw")?.checkVisibility())
      .map((figure) => figure.querySelector("figcaption > span")?.textContent?.replace(/\s/g, " ")),
  );
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

for (const scripts of [true, false]) {
  test.describe(`scripts=${scripts}`, () => {
    test.use({ javaScriptEnabled: scripts });

    test(`choosing a version shows its own drawings, scripts=${scripts}`, async ({ page }) => {
      const drawings = await serve(page);
      await page.goto(POUCH);
      expect(await captions(page)).toEqual(["Black, Olive · to scale, 5 cm grid", "Black, Olive · Inside"]);
      // Without scripts, browsers load every lazy image at once, the hidden set's too.
      if (scripts) await expect.poll(() => [...drawings]).toEqual(["example-pouch"]);
      await page.getByRole("radio", { name: "White edition" }).check();
      expect(await captions(page)).toEqual(["White edition · to scale, 5 cm grid", "White edition · Inside"]);
      await expect.poll(() => [...drawings]).toContain("example-pouch-white");
      await page.getByRole("radio", { name: "Olive" }).check();
      expect(await captions(page)).toEqual(["Black, Olive · to scale, 5 cm grid", "Black, Olive · Inside"]);
      const deep = page.locator(".media > figure").first().getByText("deep").filter({ visible: true });
      await expect(deep).toHaveText(/^6.cm/);
      expect(await sideways(page)).toBe(0);
    });

    test(`a version drawn by its front alone gives it the whole panel, scripts=${scripts}`, async ({ page }) => {
      await serve(page);
      await page.goto(FRONT);
      expect(await captions(page)).toEqual(["Black · to scale, 5 cm grid", "Black · Inside"]);
      await page.getByRole("radio", { name: "White edition" }).check();
      expect(await captions(page)).toEqual(["White edition · to scale, 5 cm grid"]);
      const [panel, media] = await page.evaluate(() => {
        const [view] = [...document.querySelectorAll(".media > figure .vw")].filter((view) => view.checkVisibility());
        const shown = innerWidth < 900 ? view : view?.closest("figure");
        return [shown?.getBoundingClientRect().width ?? 0, document.querySelector(".media")?.clientWidth ?? -1];
      });
      expect(panel).toBeCloseTo(media ?? -1, 0);
      expect(await sideways(page)).toBe(0);
    });

    test(`a card keeps the drawing its caption names whichever version is chosen, scripts=${scripts}`, async ({
      page,
    }) => {
      await serve(page);
      await page.goto("/pouches");
      const card = page.locator('[data-model="example-edition-pouch"]');
      const drawing = async () => ({
        caption: (await card.locator("figcaption").textContent())?.replace(/\s/g, " "),
        images: await card
          .locator(".draw img")
          .evaluateAll((all) => all.map((img) => img.getAttribute("src")?.split("/")[2])),
        // As shown, so a label the switch hides reads as nothing.
        sizes: (await card.locator(".draw .dim").allInnerTexts()).map((size) => size.replace(/\s+/g, " ").trim()),
      });
      const opened = await drawing();
      expect(opened.caption).toBe("Black, Olive · to scale, 5 cm grid");
      expect(new Set(opened.images)).toEqual(new Set(["example-pouch"]));
      expect(opened.sizes.filter((size) => size === "5 cm deep")).toHaveLength(1);
      await card.getByRole("radio", { name: "White edition" }).check();
      expect(await drawing()).toEqual(opened);
      await card.getByRole("radio", { name: "Olive" }).check();
      expect((await drawing()).sizes).toEqual(opened.sizes.map((size) => size.replace("5 cm deep", "6 cm deep")));
    });

    test(`an expanding bag shows both sizes, scripts=${scripts}`, async ({ page }) => {
      await serve(page);
      for (const path of [ROLL, PLAIN]) {
        await page.goto(path);
        expect(await captions(page)).toEqual(
          ["18 L", "40 L"].flatMap((size) => [`${size} · to scale, 10 cm grid`, `${size} · Inside`]),
        );
        // The check itself needs scripts, so its choice of size shows only with them.
        await expect(page.getByRole("group", { name: "Airline fit at" })).toBeVisible({ visible: scripts });
        expect(await sideways(page)).toBe(0);
        // One scale: each front is as many times taller as the bag is, and a 390 px phone still shows 122 px of the smaller.
        const [closed = 0, open = 0] = await page
          .locator(".media .view-front img")
          .evaluateAll((images) => images.map((image) => image.getBoundingClientRect().height));
        expect(Math.abs(open / closed - 620 / 440)).toBeLessThan(0.01);
        if (await page.evaluate(() => innerWidth >= 390)) expect(closed).toBeGreaterThanOrEqual(122);
      }
    });
  });
}

test("a bag that expands past its class is drawn at its opening size's scale, and each view can be seen whole", {
  tag: "@once",
}, async ({ page }) => {
  await serve(page);
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    // Front, side, back, ¾ and inside at both sizes, and the duffel's front and ¾, its ¾ at 36 L and its four views worn. The zip
    // pack's five and its two expanded sides.
    for (const [path, count] of [
      [ROLL, 10],
      [PLAIN, 10],
      [DUFFEL, 7],
      [ZIP, 7],
    ] as const) {
      await page.goto(path);
      const views = page.locator(".media .vw img");
      await expect(views).toHaveCount(count);
      for (const view of await views.all()) {
        await view.evaluate((img) => img.scrollIntoView({ block: "center", inline: "center" }));
        // A box on part of a pixel can be counted a hair short of whole.
        await expect(view, `${path} at ${width} px, ${await view.getAttribute("alt")}`).toBeInViewport({ ratio: 0.99 });
      }
      if (width < 1280 || path === DUFFEL || path === ZIP) continue;
      // 440 and 620 mm, 600 mm being 192 px on a list and 1.4 times that on the page.
      const fronts = await page
        .locator(".media .view-front img")
        .evaluateAll((images) => images.map((image) => Math.round(image.getBoundingClientRect().height)));
      expect(fronts, path).toEqual([197, 278]);
    }
  }
});

test("a state's four views stand two to a row on a wide screen, and in one row that scrolls on a phone", async ({
  page,
}) => {
  await serve(page);
  for (const width of [320, 390, 899, 900, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(DUFFEL);
    const at = `at ${width} px`;
    const views = await page.locator(".media .vw").evaluateAll((all) =>
      all.map((view) => {
        const [image, panel] = [view.querySelector("img"), view.closest(".media")];
        if (!image || !panel) throw new Error("a view with no drawing or panel");
        const [box, room] = [image.getBoundingClientRect(), panel.getBoundingClientRect()];
        return {
          caption: image.closest("a")?.dataset.caption ?? "",
          row: Math.round((view.querySelector(".vlab") ?? view).getBoundingClientRect().bottom),
          foot: box.bottom,
          // Inside the panel's border, which is 1 px.
          inside: Math.min(box.left - room.left, room.right - 1 - box.right),
        };
      }),
    );
    const worn = views.filter(({ caption }) => caption.startsWith("Backpack"));
    const rows = [...new Set(worn.map(({ row }) => row))].map((row) =>
      worn.filter((view) => view.row === row).map(({ caption }) => caption.replace("Backpack · ", "")),
    );
    if (width < 900) expect(rows, at).toEqual([["Front", "Side", "Back", "¾"]]);
    else {
      expect(rows, at).toEqual([
        ["Front", "Side"],
        ["Back", "¾"],
      ]);
      // No line runs under them, so the ¾ stands level with the back, both to their feet.
      const [back, iso] = ["Back", "¾"].map((view) => worn.find(({ caption }) => caption.endsWith(view))?.foot ?? NaN);
      expect(Math.abs(Number(back) - Number(iso)), `the ¾ beside the back ${at}`).toBeLessThanOrEqual(1);
      for (const { caption, inside } of views) expect(inside, `${caption} ${at}`).toBeGreaterThanOrEqual(5);
    }
    expect(await sideways(page), at).toBe(0);
  }
});

test("a bag's expanded sides come last, smallest first, as tall as its own side, and only on its page", async ({
  page,
}) => {
  const asked = await serve(page);
  for (const width of [320, 390, 900, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(ZIP);
    const at = `at ${width} px`;
    const sides = page.locator(".media .view-side");
    await expect(sides, at).toHaveCount(3);
    for (const [i, name] of [/, 30.L, side view$/, /, 38.L, side view$/, /, 46.L, side view$/].entries())
      await expect(sides.nth(i).getByRole("img", { name }), at).toHaveCount(1);
    await expect(page.locator(".media .draw.state .dim"), `${at}: no size of an expanded side`).toHaveCount(0);
    const boxes = await sides.evaluateAll((views) =>
      views.map((view) => {
        const { width = 0, height = 0 } = view.querySelector("img")?.getBoundingClientRect() ?? {};
        return { width, height: Math.round(height * 10) / 10 };
      }),
    );
    expect(new Set(boxes.map(({ height }) => height)).size, `${at}: ${JSON.stringify(boxes)}`).toBe(1);
    const widths = boxes.map((box) => box.width);
    expect(widths, at).toEqual(widths.toSorted((a, b) => a - b));
    expect(await sideways(page), at).toBe(0);
  }
  asked.clear();
  await page.goto("/backpacks");
  await page.locator('img[src*="example-zip/"]').first().scrollIntoViewIfNeeded();
  await expect.poll(() => asked.has("example-zip")).toBe(true);
  expect([...asked].filter((code) => /^example-zip-/.test(code))).toEqual([]);
});

test("a bag with only a front and a back shows both, then its ¾ alone partly rolled and its front alone full", async ({
  page,
}) => {
  const asked = await serve(page);
  const views = (scope: string) =>
    page
      .locator(`${scope} .vw`)
      .evaluateAll((all) => all.map((view) => /view-([a-z]+)/.exec(view.className)?.[1] ?? view.className));
  for (const width of [320, 390, 900, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(FOLD);
    const at = `page at ${width} px`;
    expect(await views(".media"), at).toEqual(["front", "back", "iso", "front"]);
    for (const name of [
      /, 45.L, front view$/,
      /, 45.L, back view$/,
      /, Partly rolled, three-quarter view$/,
      /, 70.L, front view$/,
    ])
      await expect(page.locator(".media").getByRole("img", { name }), at).toHaveCount(1);
    await expect(page.locator(".media .draw.state .dim"), `${at}: no size of a state`).toHaveCount(0);
    expect(await sideways(page), at).toBe(0);
    asked.clear();
    await page.goto("/pouches");
    const card = '[data-model="example-fold-tote"] .draw';
    expect(await views(card), `card at ${width} px`).toEqual(["front", "back"]);
    await page.locator(card).scrollIntoViewIfNeeded();
    for (const view of ["front", "back"]) await expect(page.locator(`${card} .view-${view} img`)).toBeVisible();
    expect(
      [...asked].filter((code) => /^example-fold-/.test(code)),
      `list at ${width} px`,
    ).toEqual([]);
    expect(await sideways(page), `list at ${width} px`).toBe(0);
  }
});

test("a back that lies down is as wide as the front, and its upright line as long as the bag is deep", async ({
  page,
}) => {
  await serve(page);
  const measured = async (scope: string) => {
    // A card further down shows its drawings once the page's first has arrived.
    for (const view of ["front", "back"]) await expect(page.locator(`${scope} .view-${view} img`)).toBeVisible();
    return page.locator(scope).evaluate((panel) => {
      const box = (selector: string) => {
        const shown = [...panel.querySelectorAll(selector)].find((el) => el.checkVisibility());
        if (!shown) throw new Error(`no ${selector}`);
        const { width, height, bottom } = shown.getBoundingClientRect();
        return { width, height, bottom };
      };
      const label = [...panel.querySelectorAll<HTMLElement>(".view-back .dh")].find((el) => el.checkVisibility());
      return {
        front: box(".view-front img"),
        back: box(".view-back img"),
        across: box(".view-back .dw span svg"),
        up: box(".view-front .dh > span"),
        line: box(".view-back .dh > span"),
        label: label?.textContent.replace(/\s+/g, " "),
      };
    });
  };
  const drawn = async (scope: string, deep: number, at: string) => {
    const { front, back, across, up, line, label } = await measured(scope);
    expect(label, at).toBe(`${deep / 10} cm deep`);
    // One scale for every line: 600 mm across, 300 mm up the front and the depth up the back.
    const mm = across.width / 600;
    expect(Math.abs(up.height - 300 * mm), `${at}: the front's height line`).toBeLessThanOrEqual(1);
    expect(Math.abs(line.height - deep * mm), `${at}: the back's depth line`).toBeLessThanOrEqual(1);
    expect(Math.abs(back.width - front.width), `${at}: as wide as the front`).toBeLessThanOrEqual(1.5);
    expect(Math.abs(back.height - 280 * mm), `${at}: drawn 280 mm deep`).toBeLessThanOrEqual(1);
    expect(Math.abs(line.bottom - back.bottom), `${at}: the line on the bag's lower edge`).toBeLessThanOrEqual(1);
    expect(await sideways(page), at).toBe(0);
  };
  for (const width of [320, 390, 900, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(FLAT);
    await drawn("div.card .draw", 280, `page at ${width} px`);
    await page.locator('div.card .bsw input[value="2"]').check();
    await drawn("div.card .draw", 240, `the slimmer version at ${width} px`);
    await page.goto("/pouches");
    await drawn('[data-model="example-flat-duffel"] .draw', 280, `card at ${width} px`);
  }
});

test("the build knows how long a lying back's label is, and how small a narrow phone draws the line beside it", async ({
  page,
}) => {
  await serve(page);
  await page.setViewportSize({ width: 320, height: 900 });
  const measured = (scope: string) =>
    page.locator(`${scope} .view-back .dh:visible`).evaluate(
      (rule, texts) => {
        const strut = rule.querySelector("svg");
        const value = rule.querySelector("[data-i]");
        const line = rule.querySelector(":scope > span");
        if (!strut || !value || !line) throw new Error("no label or line");
        const zoom = strut.getBoundingClientRect().height / Number(strut.getAttribute("height"));
        // Without its strut a line is only as long as its label.
        strut.setAttribute("height", "0");
        const length = (text: string) => {
          value.textContent = text;
          return line.getBoundingClientRect().height;
        };
        return { zoom, whole: length(texts.whole), decimal: length(texts.decimal) };
      },
      { whole: formatCm(300, false), decimal: formatCm(305, false) },
    );
  for (const [path, scope, widest] of [
    ["/pouches", '[data-model="example-flat-duffel"] .draw', LIST_VIEW_WIDTH],
    [FLAT, "div.card .draw", PAGE_VIEW_WIDTH],
  ] as const) {
    await page.goto(path);
    await inArchivo(page);
    const { zoom, whole, decimal } = await measured(scope);
    expect(zoom, `${path}: how small it is drawn`).toBeCloseTo(PHONE_VIEW_WIDTH / widest, 2);
    for (const [label, px] of Object.entries({ whole, decimal })) {
      const kept = DEPTH_LABEL_PX[label as keyof typeof DEPTH_LABEL_PX];
      expect(px, `${path}: ${label} label`).toBeLessThanOrEqual(kept);
      expect(px, `${path}: ${label} label`).toBeGreaterThan(kept - 1);
    }
  }
});

test("the full-size viewer holds the chosen version's drawings, named, and gives focus back to the one last seen", async ({
  page,
}) => {
  await serve(page);
  await gotoReady(page, POUCH);
  const names = () =>
    page
      .locator("dialog figcaption")
      .evaluateAll((all) => all.map((el) => el.textContent?.split(" · ").slice(0, 2).join(" · ")));
  const views = ["Front", "Side", "Back", "¾", "Inside"];
  const drawn = (set: string) => views.map((view) => `${set} · ${view}`);
  const open = async (set: string) => {
    await page.locator(`.media a[data-caption="${set} · Front"]`).click();
    await expect(page.locator("dialog")).toBeVisible();
    expect((await names()).slice(0, 5)).toEqual(drawn(set));
  };
  await open("Black, Olive");
  expect((await names()).join()).not.toContain("White edition");
  await page.keyboard.press("Escape");
  await expect(page.locator(`.media a[data-caption="Black, Olive · Front"]`)).toBeFocused();
  await page.getByRole("radio", { name: "White edition" }).check();
  await open("White edition");
  expect((await names()).join()).not.toContain("Black, Olive ·");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".viewer-count")).toHaveText(/^3 of/);
  await page.keyboard.press("Escape");
  await expect(page.locator(`.media a[data-caption="White edition · Back"]`)).toBeFocused();
  // Both sizes of an expanding bag, whichever was opened.
  await gotoReady(page, PLAIN);
  await page.locator(".media a[data-viewer]").first().click();
  await expect(page.getByRole("dialog", { name: "Drawings: Example Roll Pack Plain" })).toBeVisible();
  expect((await names()).map((name) => name?.replace(/\s/g, " "))).toEqual([...drawn("18 L"), ...drawn("40 L")]);
});

test("a choice of size is said, and goes when the airline list does not load", async ({ page }) => {
  await serve(page);
  await gotoReady(page, ROLL);
  const choice = page.getByRole("group", { name: "Airline fit at" });
  await choice.getByRole("radio", { name: "40 L", exact: true }).check();
  await expect(page.locator(".card [role=status]")).toHaveText(/^Airline fit at 40.L\.$/);
  await page.route(/\/assets\/[^/]*summary[^/]*\.json/, (route) => route.abort());
  await gotoReady(page, ROLL);
  await page.locator(".af").scrollIntoViewIfNeeded();
  await expect(page.locator(".af")).toHaveText(/didn’t load/);
  await expect(choice).toBeHidden();
});

test("each size of an expanding bag has its own airline results", async ({ page }) => {
  const problems = await watch(page);
  await serve(page);
  await gotoReady(page, ROLL);
  const summary = page.locator(".af");
  await summary.scrollIntoViewIfNeeded();
  await expect(summary.locator("canvas")).toHaveCount(4);
  const small = await summary.textContent();
  await page.getByRole("radio", { name: "40" }).check();
  await expect(summary).not.toHaveText(small ?? "");
  // One bag at two sizes, so its photos stay.
  await expect(page.locator(".media .photos li").first()).toBeVisible();
  await page.locator("#fit summary").click();
  await expect(page.locator("#fit tbody tr")).toHaveCount(10);
  const cells = page.locator("#fit tbody");
  const large = await cells.textContent();
  await page.getByRole("radio", { name: "18" }).check();
  await expect(cells).not.toHaveText(large ?? "");
  await expect(summary).toHaveText(small ?? "");
  expect(problems).toEqual([]);
});

test("pages with several drawing sets have no accessibility problems", async ({ page }) => {
  await serve(page);
  for (const path of [ROLL, PLAIN, POUCH, FRONT, DUFFEL, ZIP, FLAT, FOLD, "/backpacks", "/pouches"]) {
    await gotoReady(page, path);
    expect((await new AxeBuilder({ page }).analyze()).violations, path).toEqual([]);
  }
});
