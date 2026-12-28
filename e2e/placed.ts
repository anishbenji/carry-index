import type { Locator } from "@playwright/test";

/** What never stands still is a fault of the page's own: it fails here, and nothing is tapped. */
const LIMIT = 5000;

/** An element's box once it has stood still for five frames: the page can be gliding, and a panel sliding in. */
export const still = (el: Locator) =>
  el.evaluate(async (el, limit) => {
    const end = performance.now() + limit;
    let box = el.getBoundingClientRect();
    for (let same = 0; same < 5; ) {
      if (performance.now() > end) throw Error(`still moving after ${limit} ms, now at ${box.x}, ${box.y}`);
      await new Promise(requestAnimationFrame);
      const now = el.getBoundingClientRect();
      same = now.x === box.x && now.y === box.y && now.width === box.width && now.height === box.height ? same + 1 : 0;
      box = now;
    }
    return { x: box.x, y: box.y, width: box.width, height: box.height };
  }, LIMIT);

/**
 * Brings an element's middle to a part of the window's height and gives that middle once the page stands still. The page
 * can move by itself after a scroll, as the popup's own glide does, and a place measured at once is then off.
 */
export async function placed(el: Locator, part = 0.5) {
  await el.evaluate(
    async (el, [part, limit]) => {
      const end = performance.now() + limit;
      for (let same = 0; same < 5; ) {
        if (performance.now() > end) throw Error(`the page still moves ${limit} ms after a scroll, now at ${scrollY}`);
        const { y, height } = el.getBoundingClientRect();
        const from = scrollY;
        scrollBy({ top: y + height / 2 - innerHeight * part, behavior: "instant" });
        same = Math.abs(scrollY - from) < 1 ? same + 1 : 0;
        await new Promise(requestAnimationFrame);
      }
    },
    [part, LIMIT] as const,
  );
  const box = await still(el);
  return [box.x + box.width / 2, box.y + box.height / 2] as const;
}
