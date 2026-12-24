import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { listingGeometryCss } from "../apps/web/build/drawings.ts";
import { loadRenderer } from "../apps/web/build/static-site.ts";
import { buildSwitchCss } from "../apps/web/src/build-switch.ts";
import { drawingScaleCss, drawingScales } from "../apps/web/src/drawing-scale.ts";
import type { BodyBox, BodyCentre, Drawing, DrawingSet } from "../apps/web/src/drawings.ts";
import { bodyTilt, tiltedCss } from "../apps/web/src/drawings.ts";
import { CATALOGUE } from "../apps/web/test/fixtures.ts";
import type { PublicModel } from "../packages/schema/src/public.ts";
import { inlineTableSheet } from "./comparison-fixture.ts";

export interface TiltedBody {
  box: BodyBox;
  centre: BodyCentre;
}

const REPO = fileURLToPath(new URL("../", import.meta.url));
// A live bag with front, back and three-quarter views, whose page has the rules for them.
const BAG_HOST = "/bags/dsptch-unit-shoulder-bag";

/** A 400 by 180 mm bag, off its frame's middle and 40 degrees from level, with a strap end past its stated width. */
const BODIES: Record<"front" | "back", TiltedBody> = {
  front: { box: [110, 200, [0, 0, 280, 300], 40], centre: [145, 280] },
  back: { box: [110, 200, [0, 0, 280, 300], -40], centre: [135, 280] },
};
const SKETCHES = {
  front:
    '<g transform="rotate(40 140 150)"><rect x="45" y="110" width="200" height="90"/><path d="M245 150h12M45 130L20 40"/></g>',
  back: '<g transform="rotate(-40 140 150)"><rect x="35" y="110" width="200" height="90"/><path d="M35 150h-12M235 130L260 40"/></g>',
  iso: '<path d="M60 40L230 210L170 280L20 120Z"/>',
};

/** Puts a made-up tilted bag on a built bag page or list, with its own drawings, sheet and policy. */
export async function tiltedPage(page: Page, kind: "bag page" | "list card") {
  const base = CATALOGUE.models[0];
  const [first, second] = base?.builds ?? [];
  if (!base || !first || !second) throw new Error("Missing synthetic model");
  const size = (build: typeof first, width: number) => ({
    ...build,
    dimensionsMm: { height: 180, width, depth: 90 },
    dimensionsInches: null,
  });
  const slug = "example-tilted-bag";
  const host = kind === "bag page" ? BAG_HOST : "/backpacks";
  const path = kind === "bag page" ? `/bags/${slug}` : host;
  const model: PublicModel = {
    ...base,
    slug,
    photos: [],
    builds: [size(first, 400), size(second, 320)],
  };
  const drawing = (view: keyof typeof SKETCHES): Drawing => {
    const image = { src: `/drawings/synthetic/sketch/synthetic-sketch-${view}.svg`, width: 280, height: 300 };
    if (view === "iso") return image;
    const { box, centre } = BODIES[view];
    const tilt = bodyTilt(
      box,
      centre,
      model.builds.map((build) => build.dimensionsMm),
    );
    if (!tilt) throw new Error("The synthetic bag is not tilted");
    return { ...image, scale: 300 / (box[1] - box[0]), tilt };
  };
  const set: DrawingSet = { front: drawing("front"), back: drawing("back"), iso: drawing("iso") };
  const sets = { [model.slug]: set };
  const { render } = await loadRenderer(`${REPO}apps/web/`);
  const body = render(
    kind === "bag page"
      ? { kind: "bag", model, drawing: set, references: CATALOGUE.references }
      : { kind: "backpacks", models: [model], drawings: sets },
  );
  const scales = drawingScales([model], sets);
  const rules =
    kind === "bag page"
      ? buildSwitchCss(2) + tiltedCss([set])
      : drawingScaleCss(scales) + listingGeometryCss([model], sets, scales) + buildSwitchCss(2);
  await page.route("**/drawings/synthetic/**", (route) => {
    const view = /-sketch-(front|back|iso)\.svg/.exec(route.request().url())?.[1] as keyof typeof SKETCHES;
    return route.fulfill({
      contentType: "image/svg+xml",
      body: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 280 300"><g fill="none" stroke="#111" stroke-width="2">${SKETCHES[view]}</g></svg>`,
    });
  });
  await page.route(`**${path}`, async (route) => {
    const response = await route.fetch({ url: new URL(host, route.request().url()).href });
    const html = (await response.text()).replace(/<body>[\s\S]*<\/body>/, () => `<body>${body}</body>`);
    const built = /<style>([\s\S]*?)<\/style>/.exec(html)?.[1];
    if (!built) throw new Error("Missing built stylesheet");
    const css = (kind === "bag page" ? built : inlineTableSheet()) + rules;
    const headers = response.headers();
    headers["content-security-policy"] = (headers["content-security-policy"] ?? "").replace(
      /style-src ([^;]*)/,
      (_, sources) => `style-src ${sources} 'sha256-${createHash("sha256").update(css).digest("base64")}'`,
    );
    await route.fulfill({ response, headers, body: html.replace(built, () => css) });
  });
  return { path, model, bodies: { [model.slug]: BODIES } };
}
