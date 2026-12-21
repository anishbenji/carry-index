import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import { expect, test } from "@playwright/test";
import { listingGeometryCss } from "../../apps/web/build/drawings.ts";
import { laterFiles } from "../../apps/web/build/later-cards.ts";
import { loadRenderer } from "../../apps/web/build/static-site.ts";
import { drawingScaleCss, drawingScales } from "../../apps/web/src/drawing-scale.ts";
import type { Drawing, View } from "../../apps/web/src/drawings.ts";
import { CATALOGUE } from "../../apps/web/test/fixtures.ts";
import type { PublicModel } from "../../packages/schema/src/public.ts";

const repo = fileURLToPath(new URL("../../", import.meta.url));

test("30 synthetic models keep every drawing, the last 10 in data, within the HTML and CSS budgets", {
  tag: "@once",
}, async () => {
  const base = CATALOGUE.models[0];
  const first = base?.builds[0];
  if (!base || !first) throw new Error("Missing synthetic fixture");
  const models: PublicModel[] = Array.from({ length: 30 }, (_, i) => ({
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
      ) as Record<View, Drawing>,
    ]),
  );
  const scales = drawingScales(models, drawings);
  const { render } = await loadRenderer(`${repo}apps/web/`);
  let template = readFileSync(`${repo}apps/web/dist/client/backpacks.html`, "utf8");
  const original = /<style>([\s\S]*?)<\/style>/.exec(template)?.[1];
  if (!original) throw new Error("Missing built stylesheet");
  const css = original + drawingScaleCss(scales) + listingGeometryCss(models, drawings, scales);
  template = template.replace(original, css);
  const document = (later?: { build: string; after: number }) =>
    template.replace(
      /<body>[\s\S]*<\/body>/,
      () => `<body>${render({ kind: "backpacks", models, drawings, drawingScales: scales, later })}</body>`,
    );
  const { build, files } = laterFiles(document());
  const html = document({ build, after: 20 });
  const data = [...files.values()].join("");
  expect(html.match(/<li class="card"/g)).toHaveLength(30);
  expect(html.match(/<img /g)).toHaveLength(80);
  const sources = `${html}${data}`.match(/\/drawings\/synthetic-\d+\/sketch\/\w+\.svg/g);
  expect(new Set(sources).size).toBe(120);
  for (const level of [8, 9]) {
    const htmlBytes = gzipSync(html, { level }).length;
    const cssBytes = gzipSync(css, { level }).length;
    console.log(`gzip ${level} HTML ${htmlBytes} B, CSS ${cssBytes} B`);
    expect(htmlBytes).toBeLessThanOrEqual(39999);
    expect(cssBytes).toBeLessThan(10000);
  }
  for (const quality of [4, 11]) {
    const options = { params: { [constants.BROTLI_PARAM_QUALITY]: quality } };
    const htmlBytes = brotliCompressSync(html, options).length;
    const cssBytes = brotliCompressSync(css, options).length;
    console.log(`Brotli ${quality} HTML ${htmlBytes} B, CSS ${cssBytes} B`);
    expect(htmlBytes).toBeLessThanOrEqual(39999);
    expect(cssBytes).toBeLessThan(10000);
  }
});
