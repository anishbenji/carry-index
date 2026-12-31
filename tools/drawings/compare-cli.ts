/**
 * Compares an optimised drawing set in the private store, as the site will serve it, with its signed-off original, in
 * Chromium:
 *
 *   bun tools/drawings/compare-cli.ts <set> <store> <signed-off sketch folder> <sheet.png> [<folder of the replaced set>]
 *
 * Prints each served view's ink difference at twice the card size and writes a contact sheet: the replaced drawing
 * (where given), the signed-off one and the one served, at card size and at twice that.
 */
import { join } from "node:path";
import { cleanDrawing, cleanForViewing, servedDrawing, viewBoxSize } from "../../apps/web/build/drawings.ts";
import { drawingFile } from "../../apps/web/src/drawings.ts";
import { REPO_ROOT } from "../../packages/checks/src/cli/root.ts";
import { approvedUnscaledFiles } from "../../packages/pipeline/src/public.ts";
import { inkDifference } from "./optimise.ts";
import { absentViews, readSketch, setArguments, sketchName, sketchViews, UNSCALED_VIEWS } from "./sketches.ts";

/**
 * The height in CSS pixels of the tallest bag's drawing on a listing card. Every set is compared at twice this, whatever
 * its own bag's height: shorter bags are then judged larger than readers see them, and the figures compare between bags.
 */
const CARD_HEIGHT = 200;
/**
 * Above this share of changed ink a view is flagged for a closer look. Lines are a few pixels wide at this size, so
 * moving their edges by a fraction of a pixel already counts: on 7 Dec 2026 the build's grid alone changed 38 of the 41
 * committed views it redraws by 2.3 to 4.9 %. The other three, the EDX's front, side and back, have the thinnest lines:
 * 5.7 to 7.4 %, flagged, and no detail lost when looked at.
 */
const FLAG_ABOVE = 0.05;

const usage = "compare-cli.ts <set> <store> <signed-off sketch folder> <sheet.png> [<folder of the replaced set>]";

/**
 * The drawings shown on one row of the comparison sheet: the replaced drawing (where given) and the new drawing as
 * the site serves them, beside the signed-off original. The replaced one may hold white: it may be there to show that
 * fault mended.
 */
export function sheetDrawings(
  signedOff: string,
  committed: string,
  replaced?: string,
): { replaced: string | undefined; "signed off": string; served: string } {
  return {
    replaced: replaced === undefined ? undefined : servedDrawing(cleanForViewing(replaced)),
    "signed off": cleanDrawing(signedOff),
    served: servedDrawing(cleanDrawing(committed)),
  };
}

/** A drawing as an image source, with the size attributes a canvas needs to draw an SVG without guessing. */
export function imageSource(svg: string): { src: string; width: number; height: number } {
  const text = cleanForViewing(svg);
  const { width, height } = viewBoxSize(text);
  const sized = text.replace(/<svg\b([^>]*)>/, (_, attributes: string) => {
    const others = attributes.replace(/\s(?:width|height)="[^"]*"/g, "");
    return `<svg${others} width="${width}" height="${height}">`;
  });
  return { src: `data:image/svg+xml;base64,${Buffer.from(sized).toString("base64")}`, width, height };
}

if (import.meta.main) {
  const { set, folder: store, rest } = setArguments(process.argv.slice(2), usage);
  const [folder, sheet, replacedFolder] = rest;
  if (!folder || !sheet) throw new Error(`usage: bun tools/drawings/${usage}`);
  const approved = approvedUnscaledFiles(REPO_ROOT);

  const out = join(store, set);
  const views = sketchViews(
    set,
    folder,
    out,
    UNSCALED_VIEWS.filter((view) => approved.has(drawingFile(set, view))),
    absentViews(REPO_ROOT, set),
  );
  const { chromium } = await import("@playwright/test");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1900, height: 1000 } });
    /** One grey value per pixel of the drawing on white, `2 * CARD_HEIGHT` pixels high. */
    const render = (svg: string): Promise<number[]> =>
      page.evaluate(
        async ({ src, width, height, pixels }) => {
          const image = new Image();
          image.src = src;
          await image.decode();
          const canvas = document.createElement("canvas");
          canvas.height = pixels;
          canvas.width = Math.round((pixels * width) / height);
          const context = canvas.getContext("2d");
          if (!context) throw new Error("no canvas");
          context.fillStyle = "#fff";
          context.fillRect(0, 0, canvas.width, canvas.height);
          context.drawImage(image, 0, 0, canvas.width, canvas.height);
          const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
          return Array.from({ length: data.length / 4 }, (_, i) => data[i * 4] as number);
        },
        { ...imageSource(svg), pixels: 2 * CARD_HEIGHT },
      );

    const rows: string[] = [];
    for (const view of views) {
      const name = sketchName(set, view);
      const signedOff = readSketch(folder, name);
      const committed = readSketch(out, name);
      if (signedOff === undefined || committed === undefined) throw new Error(`${name}: missing`);
      const drawings = sheetDrawings(
        signedOff,
        committed,
        replacedFolder ? readSketch(replacedFolder, name) : undefined,
      );
      const difference = inkDifference(await render(signedOff), await render(drawings.served));
      const percent = `${(100 * difference).toFixed(2)}%`;
      console.log(`${name}: ink difference ${percent}${difference > FLAG_ABOVE ? ": FLAG, look closely" : ""}`);
      const cells = [CARD_HEIGHT, 2 * CARD_HEIGHT].flatMap((height) =>
        Object.entries(drawings).map(([label, svg]) =>
          svg === undefined
            ? ""
            : `<figure><img src="${imageSource(svg).src}" height="${height}"><figcaption>${label}</figcaption></figure>`,
        ),
      );
      rows.push(`<h2>${name}, ink difference ${percent}</h2><div>${cells.join("")}</div>`);
    }
    await page.setContent(
      `<style>body{font:14px sans-serif;background:#fff}div{display:flex;gap:24px;align-items:end}figure{margin:0}</style>${rows.join("")}`,
    );
    await page.evaluate(() => Promise.all(Array.from(document.images, (image) => image.decode())));
    await page.screenshot({ path: sheet, fullPage: true });
  } finally {
    await browser.close();
  }
}
