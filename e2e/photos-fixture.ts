import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { loadDrawings } from "../apps/web/build/drawings.ts";
import { loadRenderer } from "../apps/web/build/static-site.ts";
import { bagAlignCss, DRAWINGS } from "../apps/web/src/drawings.ts";
import { photoRules } from "../apps/web/src/photos.ts";
import { modelSummary } from "../apps/web/src/view.ts";
import { CATALOGUE } from "../apps/web/test/fixtures.ts";
import { PHOTO } from "../apps/web/test/photo-fixture.ts";

export const PHOTO_PAGE = "/bags/aer-city-pack-2";
const REPO = fileURLToPath(new URL("../", import.meta.url));

export const SYNTHETIC_PHOTO =
  '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640" viewBox="0 0 640 640"><path fill="white" d="M0 0h640v640H0z"/><rect x="120" y="65" width="330" height="510" rx="60" fill="#36556c"/><path fill="none" stroke="#dce6eb" stroke-width="8" d="M150 355h270v165H150zM200 100v-40h150v40"/><text x="285" y="245" text-anchor="middle" fill="white" font-size="32">SYNTHETIC</text></svg>';

export async function syntheticGallery(
  page: Page,
  slug = "aer-city-pack-2",
  trim?: typeof PHOTO.trim,
  options: { withoutHas?: boolean; labels?: readonly string[]; splitVersions?: boolean; count?: number } = {},
) {
  const code = DRAWINGS[slug];
  if (!code) throw new Error("Missing drawing set");
  const base = CATALOGUE.models[0];
  if (!base) throw new Error("Missing synthetic model");
  const versions = modelSummary(base).versions;
  const second = versions[1];
  if (!second) throw new Error("Missing second synthetic version");
  const model = {
    ...base,
    slug,
    builds: options.splitVersions
      ? ([
          ...base.builds,
          {
            ...base.builds[1],
            slug: "example-pack-empty",
            name: "Example Pack Empty",
            shortName: "Empty",
            weightGrams: 1500,
          },
        ] as typeof base.builds)
      : base.builds,
    drawings: (["front", "side", "back", "three-quarter"] as const).map((view) => ({
      view,
      file: `drawings/${code}/sketch/${code}-sketch-${view === "three-quarter" ? "iso" : view}.svg`,
    })),
    photos: Array.from({ length: options.count ?? 8 }, (_, i) => ({
      ...PHOTO,
      paths: Object.fromEntries(
        Object.entries(PHOTO.paths).map(([format, path]) => [format, path.replace("sample-", `sample-${i + 1}-`)]),
      ) as typeof PHOTO.paths,
      alt: `Synthetic pack, view ${i + 1}`,
      viewer_caption: `Light, Heavy · Synthetic view ${i + 1}`,
      tile_label: options.labels?.[i % options.labels.length] ?? (i % 2 ? "Light" : "Light, Heavy"),
      versions: options.splitVersions
        ? (i === 2 ? versions : [[1, 5].includes(i) ? second : versions[0]]).map((b) => ({
            slug: b.slug,
            name: b.shortName ?? b.name,
          }))
        : base.builds.map((b) => ({ slug: b.slug, name: b.shortName ?? b.name })),
      credit_text: options.splitVersions ? `Synthetic source ${i + 1}` : PHOTO.credit_text,
      credit_url: options.splitVersions ? `https://example.org/review/${i + 1}` : PHOTO.credit_url,
      trim: trim ?? (i % 2 ? { left: 0, right: 0 } : PHOTO.trim),
    })),
  };
  const { render } = await loadRenderer(`${REPO}apps/web/`);
  const drawing = loadDrawings(REPO, [model]).sets[model.slug];
  const body = render({ kind: "bag", model, drawing, references: CATALOGUE.references });
  const files = new Set(model.photos.flatMap((photo) => Object.values(photo.paths)));
  await page.route(
    (url) => files.has(url.pathname),
    (route) => route.fulfill({ status: 200, contentType: "image/svg+xml", body: SYNTHETIC_PHOTO }),
  );
  await page.route(`**${PHOTO_PAGE}`, async (route) => {
    const response = await route.fetch();
    let html = (await response.text()).replace(/<body>[\s\S]*<\/body>/, () => `<body>${body}</body>`);
    const css = /<style>([\s\S]*?)<\/style>/.exec(html)?.[1];
    if (!css) throw new Error("Missing built stylesheet");
    const baseCss = slug === "aer-city-pack-2" ? css : css.replace(/\.dh\{bottom:[^}]+\}$/, "");
    const drawingCss = slug === "aer-city-pack-2" ? "" : bagAlignCss(model.slug, drawing);
    const styled = (baseCss + drawingCss + photoRules([model])).replaceAll(
      ":has(",
      options.withoutHas ? ":unavailable-has(" : ":has(",
    );
    html = html.replace(css, styled);
    const hash = createHash("sha256").update(styled).digest("base64");
    const headers = response.headers();
    headers["content-security-policy"] = (headers["content-security-policy"] ?? "").replace(
      /style-src ([^;]*)/,
      (_, sources) => `style-src ${sources} 'sha256-${hash}'`,
    );
    await route.fulfill({ response, headers, body: html });
  });
  return model;
}
