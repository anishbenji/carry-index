import type { Locator } from "@playwright/test";

/** What never stands still is a fault of the page's own: it fails here, and nothing is tapped. */
const LIMIT = 5000;

/**
 * An element's box once it has stood still for five frames: the page can be gliding, a panel sliding in. With `part` its
 * middle is brought to that part of the window's height first.
 */
export async function still(el: Locator, part?: number) {
  for (const end = Date.now() + LIMIT; Date.now() < end; ) {
    const box = await el.evaluate(
      async (el, [part, limit]) => {
        const end = performance.now() + limit;
        let last = "";
        for (let same = 0; same < 5; ) {
          // The chart draws all its marks again when it starts, and this one can be gone.
          if (!el.isConnected) return null;
          if (performance.now() > end) throw Error(`still moving after ${limit} ms: ${last}`);
          const { y, height } = el.getBoundingClientRect();
          const off = part === undefined ? 0 : y + height / 2 - innerHeight * part;
          if (Math.abs(off) >= 1) scrollBy({ top: off, behavior: "instant" });
          const now = JSON.stringify(el.getBoundingClientRect());
          same = now === last ? same + 1 : 0;
          last = now;
          await new Promise(requestAnimationFrame);
        }
        const { x, y, width, height } = el.getBoundingClientRect();
        return { x, y, width, height };
      },
      [part, LIMIT] as const,
    );
    if (box) return box;
  }
  throw Error(`drawn again and again for ${LIMIT} ms`);
}

/** The middle of an element, brought to a part of the window's height, once the page stands still. */
export async function placed(el: Locator, part = 0.5) {
  const { x, y, width, height } = await still(el, part);
  return [x + width / 2, y + height / 2] as const;
}
