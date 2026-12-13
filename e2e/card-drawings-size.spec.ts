import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import { expect, test } from "@playwright/test";
import { chooseBackpackCards } from "../apps/web/build/backpack-size.ts";
import { listingGeometryCss } from "../apps/web/build/drawings.ts";
import { loadRenderer } from "../apps/web/build/static-site.ts";
import { drawingScaleCss, drawingScales } from "../apps/web/src/drawing-scale.ts";
import type { DrawingSet } from "../apps/web/src/drawings.ts";
import { CATALOGUE } from "../apps/web/test/fixtures.ts";
import type { PublicModel } from "../packages/schema/src/public.ts";

const repo = fileURLToPath(new URL("../", import.meta.url));

test("80 synthetic models keep every drawing within the HTML and CSS budgets", { tag: "@once" }, async () => {
  const base = CATALOGUE.models[0];
  const first = base?.builds[0];
  if (!base || !first) throw new Error("Missing synthetic fixture");
  const models: PublicModel[] = Array.from({ length: 80 }, (_, i) => ({
    ...base,
    slug: `synthetic-pack-${i + 1}`,
    name: `Synthetic Pack ${i + 1}`,
    builds: [
      {
        ...first,
        slug: `synthetic-build-${i + 1}`,
        name: `Synthetic Build ${i + 1}`,
        capacityLitres: 20 + (i % 20),
        weightGrams: 500 + i * 7,
        dimensionsMm: { height: 450 + (i % 10) * 10, width: 300, depth: 200 },
      },
    ],
  }));
  const drawings = Object.fromEntries(
    models.map((model, i) => [
      model.slug,
      Object.fromEntries(
        ["front", "side", "back", "iso"].map((view, n) => [
          view,
          { src: `/drawings/synthetic-${i + 1}/sketch/${view}.svg`, width: [70, 50, 70, 90][n] ?? 70, height: 100 },
        ]),
      ) as DrawingSet,
    ]),
  );
  const scales = drawingScales(models, drawings);
  const { render } = await loadRenderer(`${repo}apps/web/`);
  let template = readFileSync(`${repo}apps/web/dist/client/backpacks.html`, "utf8");
  const original = /<style>([\s\S]*?)<\/style>/.exec(template)?.[1];
  if (!original) throw new Error("Missing built stylesheet");
  const css = original + drawingScaleCss(scales) + listingGeometryCss(models, drawings, scales);
  template = template.replace(original, css);
  const document = (treatment: "slim" | "without-glance" | "compact", list = models) =>
    template.replace(
      /<body>[\s\S]*<\/body>/,
      () => `<body>${render({ kind: "backpacks", models: list, drawings, drawingScales: scales, treatment })}</body>`,
    );
  const treatment = chooseBackpackCards(models, (treatment, list) => document(treatment, [...list]));
  const html = document(treatment);
  expect(html.match(/<li class="card"/g)).toHaveLength(80);
  expect(html.match(/<img /g)).toHaveLength(320);
  expect(new Set([...html.matchAll(/<img[^>]* src="([^"]+)"/g)].map((match) => match[1])).size).toBe(320);
  for (const level of [8, 9]) {
    expect(gzipSync(html, { level }).length).toBeLessThanOrEqual(35999);
    expect(gzipSync(css, { level }).length).toBeLessThan(10000);
  }
  for (const quality of [4, 11]) {
    const options = { params: { [constants.BROTLI_PARAM_QUALITY]: quality } };
    expect(brotliCompressSync(html, options).length).toBeLessThanOrEqual(35999);
    expect(brotliCompressSync(css, options).length).toBeLessThan(10000);
  }
});
