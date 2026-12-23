import { mkdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromium } from "@playwright/test";
import { inputReader } from "../../../packages/deploy/src/repo-read.ts";
import { writePictures } from "./clean-png.ts";
import { loadSite, siteInputs } from "./load-site.ts";
import { sharingCards } from "./sharing.ts";

const app = resolve(import.meta.dirname, "..");
const folder = join(app, "build/sharing");
const { pages, drawings } = loadSite(siteInputs(resolve(app, "../..")), join(app, "dist/sharing.catalogue.json"));
const { cards } = sharingCards(app, pages, drawings.pictures);
mkdirSync(folder, { recursive: true });
const obsolete = new Set<string>();
for (const entry of inputReader(app, "build/sharing").list("")) {
  // Only remove files named by a previous run. An unrelated file needs a human to move it.
  if (entry.kind !== "file" || !/^[a-z0-9-]+-[0-9a-f]{12}\.png$/.test(entry.name))
    throw new Error(`Unexpected entry build/sharing/${entry.name}. Move it before regenerating cards.`);
  obsolete.add(entry.name);
}
const missing = cards.filter((card) => !obsolete.delete(card.name));
if (missing.length) {
  const drawn: { name: string; png: Uint8Array }[] = [];
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ offline: true, viewport: { width: 1200, height: 630 } });
    for (const card of missing) {
      await page.setContent(card.html);
      const issue = await page.evaluate(async () => {
        const image = document.querySelector("img");
        const column = document.querySelector(".t");
        if (!image || !column) return "incomplete card";
        await image.decode();
        await document.fonts.load("750 96px A");
        await document.fonts.ready;
        if (![...document.fonts].some((face) => face.family === "A" && face.status === "loaded"))
          return "font failed to load";
        const bounds = column.getBoundingClientRect();
        // The profile SVG includes blank paper behind the right edge of the text column.
        const right =
          document.body.className === "page"
            ? bounds.right
            : Math.min(bounds.right, image.getBoundingClientRect().left);
        let bottom = bounds.top;
        for (const element of column.querySelectorAll("p,h1")) {
          const box = element.getBoundingClientRect();
          if (box.top < bottom) return `overlap at ${element.tagName} (${box.top} < ${bottom})`;
          if (box.right > right || element.scrollWidth > element.clientWidth)
            return `horizontal overflow at ${element.tagName} (${box.right} / ${right}, ${element.scrollWidth} / ${element.clientWidth})`;
          bottom = box.bottom;
        }
        return bottom > bounds.bottom ? `vertical overflow (${bottom} > ${bounds.bottom})` : undefined;
      });
      if (issue) throw new Error(`${card.page}: ${issue}`);
      drawn.push({ name: card.name, png: await page.screenshot() });
    }
  } finally {
    await browser.close();
  }
  await writePictures(folder, drawn);
}
for (const name of obsolete) rmSync(join(folder, name));
console.log(`Sharing images: ${cards.length} pages, ${missing.length} drawn, ${obsolete.size} removed`);
