import { expect, test } from "@playwright/test";
import { BODY_CENTRES, DRAWINGS } from "../apps/web/src/drawings.ts";
import { gotoReady, oneColumn } from "./ready.ts";

const CENTRES = Object.fromEntries(
  Object.entries(DRAWINGS).map(([slug, code]) => [
    slug,
    Object.fromEntries(Object.entries(BODY_CENTRES[code] ?? {}).map(([view, [x, width]]) => [view, x / width])),
  ]),
);

/** Every width and depth line on show, against the height line's scale and the body's measured middle. */
function lines(centres: typeof CENTRES) {
  return [...document.querySelectorAll(".draw .dw")]
    .filter((rule) => rule.checkVisibility())
    .map((rule) => {
      const draw = rule.closest(".draw");
      const view = rule.closest(".vw");
      const image = view?.querySelector("img");
      const height = draw?.querySelector(".dh");
      const heights = [...(draw?.querySelectorAll(".dh") ?? [])].map((el) => el.getBoundingClientRect().height);
      const line = rule.querySelector(":scope span svg")?.getBoundingClientRect();
      const text = rule.querySelector("[data-v]");
      if (!draw || !view || !image || !height || !line || !text) throw Error("Incomplete drawing");
      const name = /-sketch-(\w+)\.svg\?v=[0-9a-f]{6}$/.exec(image.getAttribute("src") ?? "")?.[1] ?? "";
      const slug = rule.closest("[data-model]")?.getAttribute("data-model") ?? location.pathname.split("/").pop() ?? "";
      const mm = (el: Element | null | undefined) => Number(el?.getAttribute("data-v"));
      const label = document.createRange();
      label.selectNodeContents(text.parentElement as Element);
      label.setStartBefore(text);
      const words = label.getBoundingClientRect();
      const box = image.getBoundingClientRect();
      // Each neighbour's line and label on their own: the box around both holds empty space beside the label.
      const near = [...draw.querySelectorAll(".dim, .vlab")]
        .filter((el) => el !== rule && el.checkVisibility({ visibilityProperty: true }) && !view.contains(el))
        .flatMap((el) => {
          const words = document.createRange();
          words.selectNodeContents(el);
          const value = el.querySelector("[data-v]");
          if (value?.parentElement) {
            words.selectNodeContents(value.parentElement);
            words.setStartBefore(value);
          }
          // The height line is its rule's border; a width line is an `svg`.
          const drawn = el.matches(".dh") ? [el] : [...el.querySelectorAll("svg")];
          return [words, ...drawn].map((part) => part.getBoundingClientRect());
        });
      const scale = Math.max(...heights) / mm(height.querySelector("[data-v]"));
      return {
        slug,
        view: name,
        length: line.width - mm(text) * scale,
        centre: line.left + line.width / 2 - (box.left + box.width * (centres[slug]?.[name] ?? Number.NaN)),
        label: words.left + words.width / 2 - (line.left + line.width / 2),
        rows: words.height / Number.parseFloat(getComputedStyle(rule).lineHeight),
        touching: [...near, ...[...draw.querySelectorAll("img")].map((img) => img.getBoundingClientRect())].filter(
          (r) =>
            r.width > 0 &&
            r.left < words.right + 4 &&
            r.right > words.left - 4 &&
            r.top < words.bottom &&
            r.bottom > words.top,
        ).length,
      };
    });
}

type Line = ReturnType<typeof lines>[number];

function check(found: readonly Line[], context: string) {
  for (const line of found) {
    const at = `${context} ${line.slug} ${line.view}`;
    expect.soft(Math.abs(line.length), `${at}: length`).toBeLessThanOrEqual(1);
    expect.soft(Math.abs(line.centre), `${at}: under the body`).toBeLessThanOrEqual(1);
    expect.soft(Math.abs(line.label), `${at}: label under its line`).toBeLessThanOrEqual(1);
    expect.soft(line.rows, `${at}: label on one row`).toBeLessThan(1.5);
    expect.soft(line.touching, `${at}: label clear of its neighbours`).toBe(0);
  }
}

test("every width and depth line is as long as the size it states and sits under the body", async ({ page }, info) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: info.project.name.startsWith("phone") ? 390 : 1280, height: 900 });
  // The lines must not wait for a drawing.
  await page.route("**/drawings/**", (route) => route.abort());
  const slugs = new Set(Object.keys(DRAWINGS));
  for (const path of ["/backpacks", "/uhmwpe-backpacks"]) {
    await gotoReady(page, path);
    for (const media of ["screen", "print"] as const) {
      await page.emulateMedia({ media });
      const found = await page.evaluate(lines, CENTRES);
      const bags = new Set(found.map((line) => line.slug));
      if (path === "/backpacks") expect(bags).toEqual(slugs);
      expect(found).toHaveLength(bags.size * 3);
      check(found, `${path} ${media}`);
    }
    await page.emulateMedia({ media: "screen" });
  }
  for (const slug of slugs) {
    await gotoReady(page, `/bags/${slug}`);
    const states = oneColumn(page)
      ? ([
          [false, ["front", "side"]],
          [true, ["back"]],
        ] as const)
      : ([[null, ["front", "side", "back"]]] as const);
    for (const [back, views] of states) {
      if (back !== null) await page.getByRole("checkbox", { name: /Back & ¾ views/ }).setChecked(back);
      const found = await page.evaluate(lines, CENTRES);
      expect(found.map((line) => line.view)).toEqual(views);
      check(found, "bag page");
    }
  }
});
