import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { loadDrawings } from "../apps/web/build/drawings.ts";
import { loadRenderer } from "../apps/web/build/static-site.ts";
import { buildSwitchCss } from "../apps/web/src/build-switch.ts";
import { photoRules } from "../apps/web/src/photos.ts";
import { modelSummary } from "../apps/web/src/view.ts";
import { DRAWINGS, REAL } from "../apps/web/test/drawing-tables.ts";
import { CATALOGUE } from "../apps/web/test/fixtures.ts";
import { PHOTO } from "../apps/web/test/photo-fixture.ts";
import type { PublicModel } from "../packages/schema/src/public.ts";

export const PHOTO_PAGE = "/bags/aer-city-pack-2";
const REPO = fileURLToPath(new URL("../", import.meta.url));

export const SYNTHETIC_PHOTO =
  '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640" viewBox="0 0 640 640"><path fill="white" d="M0 0h640v640H0z"/><rect x="120" y="65" width="330" height="510" rx="60" fill="#36556c"/><path fill="none" stroke="#dce6eb" stroke-width="8" d="M150 355h270v165H150zM200 100v-40h150v40"/><text x="285" y="245" text-anchor="middle" fill="white" font-size="32">SYNTHETIC</text></svg>';

/** The version switch's own rules, which a one-version host page leaves out. */
const multiBuildCss = () =>
  ["bag", "card", "styles"]
    .flatMap((name) => [
      ...readFileSync(`${REPO}apps/web/src/${name}.css`, "utf8").matchAll(
        /^@supports \(--multi-build: 1\) \{\n([\s\S]*?)^\}$/gm,
      ),
    ])
    .map(([, rules]) => rules)
    .join("");

export async function syntheticGallery(
  page: Page,
  slug = "aer-city-pack-2",
  trim?: typeof PHOTO.trim,
  options: {
    extra?: "open" | "packed";
    withoutHas?: boolean;
    labels?: readonly string[];
    splitVersions?: boolean;
    count?: number;
  } = {},
) {
  const code = DRAWINGS[slug];
  if (!code) throw new Error("Missing drawing set");
  const base = CATALOGUE.models[0];
  if (!base) throw new Error("Missing synthetic model");
  const versions = modelSummary(base).versions;
  const second = versions[1];
  if (!second) throw new Error("Missing second synthetic version");
  const model: PublicModel = {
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
  const drawing = loadDrawings(REPO, [model], REAL).sets[model.slug];
  if (drawing && options.extra) {
    const view = options.extra;
    const file = `/drawings/synthetic/sketch/synthetic-sketch-${view}.svg`;
    const extra = { src: file, width: 330, height: 510 };
    if (view === "open") drawing.open = [{ ...extra, label: "Tech compartment" }];
    else drawing.packed = extra;
    model.drawings.push({ view, file, ...(view === "open" ? { label: "Tech compartment" } : {}) });
    const sketch =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 330 510"><g stroke="black" stroke-width="4" fill="none"><rect x="40" y="36" width="250" height="310" rx="36"/><path d="M110 36V14H220V36M60 310V89Q60 56 90 56H240Q270 56 270 89V310ZM80 300V134H250V300M80 177H250M140 177V208H190V177M40 312L15 465Q15 493 43 493H287Q315 493 315 465L290 312M60 348L40 470H290L270 348M55 385H275M64 397H263"/></g></svg>';
    await page.route(`**${file}`, (route) => route.fulfill({ contentType: "image/svg+xml", body: sketch }));
  }
  const body = render({ kind: "bag", model, drawing, references: CATALOGUE.references });
  const files = new Set((model.photos ?? []).flatMap((photo) => Object.values(photo.paths)));
  await page.route(
    (url) => files.has(url.pathname),
    (route) => route.fulfill({ status: 200, contentType: "image/svg+xml", body: SYNTHETIC_PHOTO }),
  );
  await page.route(`**${PHOTO_PAGE}`, async (route) => {
    // The host page must retain the same gallery and unscaled drawing blocks as this fixture. No live bag has several
    // versions and an unscaled drawing, so the switch's rules are added to a one-version host. The build itself stops
    // when a live page lacks them (`CARD_BLOCKS` in site.ts).
    const host = options.extra
      ? options.count === 0
        ? "alpaka-pivot-backpack-18l"
        : "scarters-terminal-backpack-v1"
      : "ula-dragonfly-30l";
    const response = await route.fetch({ url: new URL(`/bags/${host}`, route.request().url()).href });
    let html = (await response.text()).replace(/<body>[\s\S]*<\/body>/, () => `<body>${body}</body>`);
    const css = /<style>([\s\S]*?)<\/style>/.exec(html)?.[1];
    if (!css) throw new Error("Missing built stylesheet");
    const styled = (
      css +
      (options.extra ? multiBuildCss() : "") +
      buildSwitchCss(model.builds.length) +
      photoRules([model])
    ).replaceAll(":has(", options.withoutHas ? ":unavailable-has(" : ":has(");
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
