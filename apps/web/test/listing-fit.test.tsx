import type { PublicModel } from "@cj/schema";
import { render } from "@solidjs/web";
import { describe, expect, it, vi } from "vitest";
import { listingGeometryCss } from "../build/drawings.ts";
import { BackpacksPage } from "../src/BackpacksPage.tsx";
import {
  bagPxPerMm,
  DRAWING_BANDS,
  DRAWING_ISO_GAP,
  DRAWING_PAIR_WIDTH,
  drawingScales,
  listingDrawHeight,
  listingPairWidth,
  listingSet,
  listingViewHeight,
  viewSize,
} from "../src/drawing-scale.ts";
import type { Drawing, DrawingSet } from "../src/drawings.ts";
import { listingGeometry } from "../src/listing-geometry.ts";
import { FABRIC_PAGES } from "../src/routes.ts";

import { CATALOGUE } from "./fixtures.ts";

// Synthetic sets in the two tables: "tall" has a row; "fits" has a row it does not need; "wide" one too small.
vi.mock("../src/drawings.ts", async (original) => {
  const tables = await original<typeof import("../src/drawings.ts")>();
  return {
    ...tables,
    DRAWINGS: {
      ...tables.DRAWINGS,
      tall: "tall-set",
      uneven: "tall-set",
      unmeasured: "tall-set",
      fits: "fits-set",
      wide: "wide-set",
      twin: "wide-set",
      edge: "edge-set",
      low: "low-set",
      huge: "huge-set",
      same: "same-set",
      tiny: "tiny-set",
      broad: "broad-set",
    },
    LISTING_ISO: { "huge-set": 0.95, "same-set": 1, "tiny-set": 0.2, "broad-set": 1.5 },
    LISTING_FIT: {
      "tall-set": { views: 0.9, iso: 1.02 },
      "fits-set": { views: 0.9, iso: 0.7 },
      "wide-set": { views: 0.9, iso: 0.8 },
      "edge-set": { views: 0.921, iso: 1 },
      "low-set": { views: 0.8, iso: 1.02 },
    },
  };
});

const base = CATALOGUE.models[0] as PublicModel;
const baseBuild = base.builds[0];
if (!baseBuild) throw new Error("Missing synthetic build");
const model = (slug: string, heights: readonly (number | null)[]): PublicModel => ({
  ...base,
  slug,
  category: "backpack",
  builds: heights.map((height, i) => ({
    ...baseBuild,
    slug: `${slug}-${i}`,
    weightGrams: 500 + 100 * i,
    capacityLitres: 30,
    dimensionsMm: height === null ? null : { height, width: 300, depth: 200 },
  })),
});
const view = (width: number): Drawing => ({ src: "/drawings/x/sketch/x-sketch-front.svg", width, height: 100 });
// Two bags set the scale with their front and side; the third has a back and ¾ too wide for it at full size.
const narrow: DrawingSet = { front: view(70), side: view(50), back: view(70), iso: view(40) };
const wideBack: DrawingSet = { front: view(50), side: view(40), back: view(60), iso: view(85) };
// A ¾ a little taller than its views, as the Levo 36L's, so the band's zoom floor does not move.
const fitted: DrawingSet = { ...wideBack, iso: view(60) };
const others = [model("short", [450]), model("mid", [470])];
const tall = model("tall", [500]);
const sets = { short: narrow, mid: narrow, tall: fitted, wide: wideBack, fits: narrow };
const shared = drawingScales(others, sets)["backpack:0"];
const height = (scales: ReturnType<typeof drawingScales>, bag: PublicModel, mm: number) =>
  Math.round(mm * bagPxPerMm(scales, bag));

describe("a drawing set's listing fit (LISTING_FIT)", () => {
  it("draws that set's views at its share of the shared scale and leaves the scale as the other bags set it", () => {
    const scales = drawingScales([...others, tall], sets);
    expect(scales["backpack:0"]).toEqual(shared);
    for (const other of others) {
      expect(bagPxPerMm(scales, other)).toBe(shared?.pxPerMm);
      expect(listingSet(other, narrow)).toBe(narrow);
    }
    expect(bagPxPerMm(scales, tall)).toBe((shared?.pxPerMm ?? 0) * 0.9);
  });

  it("draws that set's ¾ at its share of the views' height, so its pair fits", () => {
    const scales = drawingScales([...others, tall], sets);
    const at = height(scales, tall, 500);
    const listed = listingSet(tall, fitted) as DrawingSet;
    const iso = viewSize(listed.iso as Drawing, listingViewHeight(listed, "iso", at));
    expect(iso.height).toBe(Math.round(at * 1.02));
    expect(viewSize(fitted.back as Drawing, at).width + DRAWING_ISO_GAP + iso.width).toBeLessThanOrEqual(
      DRAWING_PAIR_WIDTH,
    );
  });

  it("stops the build when a row's sizes would still lower the scale the other bags set", () => {
    expect(() => drawingScales([...others, model("wide", [500])], sets)).toThrow(
      /LISTING_FIT rows lower backpack:0's scale: at the scale the other bags set, the drawings of wide \(\d+ px\) are wider than the 307 px column/,
    );
  });

  it("stops the build when two bags with rows lower the scale together", () => {
    expect(() =>
      drawingScales([...others, model("wide", [500]), model("twin", [500])], { ...sets, twin: wideBack }),
    ).toThrow(/LISTING_FIT rows lower backpack:0's scale: .* drawings of wide \(\d+ px\), twin \(\d+ px\) are wider/);
  });

  it("stops the build for a row on a bag whose versions are not all measured at one height", () => {
    const set = { ...sets, uneven: fitted, unmeasured: fitted };
    expect(() => drawingScales([...others, model("uneven", [500, 560])], set)).toThrow(
      /LISTING_FIT row for tall-set can't apply to uneven: .* measured and drawn at one height/,
    );
    expect(() => drawingScales([...others, model("unmeasured", [500, null])], set)).toThrow(
      /LISTING_FIT row for tall-set can't apply to unmeasured/,
    );
    expect(() => drawingScales([...others, model("unmeasured", [null])], set)).toThrow(
      /LISTING_FIT row for tall-set can't apply to unmeasured/,
    );
  });

  // A back and ¾ each as wide as tall, 8 px apart: 149 px draws 306 px wide, 150 px draws 308.
  const square = { src: "/drawings/x/sketch/x-sketch-back.svg", width: 100, height: 100 };
  const edgeSet: DrawingSet = { front: view(50), side: view(40), back: square, iso: square };
  const edge = model("edge", [400]);

  it("checks each pair at the whole pixels a card draws it at", () => {
    // At this factor 400 mm × (factor × 0.921) rounds to 150 px, though (400 mm × factor) × 0.921 rounds to 149.
    const factor = 0.4058089033659066;
    for (const [pxPerMm, height, pair] of [
      [factor, 150, 308],
      [factor * (1 - 2 ** -40), 149, 306],
    ] as const) {
      const scales = { "backpack:0": { pxPerMm, minimumZoom: 1 } };
      expect(listingDrawHeight(listingSet(edge, edgeSet), 400, bagPxPerMm(scales, edge))).toBe(height);
      expect(listingPairWidth(edge, edgeSet, bagPxPerMm(scales, edge))).toBe(pair);
      const root = document.createElement("div");
      const dispose = render(
        () => <BackpacksPage models={[edge]} drawings={{ edge: edgeSet }} drawingScales={scales} />,
        root,
      );
      const width = (key: string) => Number(root.querySelector(`.view-${key} img`)?.getAttribute("width"));
      expect(width("back") + DRAWING_ISO_GAP + width("iso")).toBe(pair);
      dispose();
    }
  });

  it("stops the build for a row on a bag in a band with a numeric override", () => {
    expect(() => drawingScales([edge], { edge: edgeSet }, DRAWING_BANDS, { edge: 0.4 })).toThrow(
      /LISTING_FIT row for edge-set can't apply in backpack:override:edge: its band has a numeric override/,
    );
  });

  it("stops the build when a pair is too wide where a filtered page draws another version", () => {
    expect(() => drawingScales([...others, tall], sets, DRAWING_BANDS, {}, [model("short", [600])])).toThrow(
      /drawings of short are \d+ px wide where a listing draws its 600 mm version .* wider than the 307 px column/,
    );
  });

  it("sets the scale from the bags without rows alone, and stops when none of them is measured", () => {
    // An unmeasured bag sets no scale; the row's bag alone would set one, which a row never may.
    expect(() => drawingScales([model("bare", [null]), model("tall", [400])], { ...sets, bare: narrow })).toThrow(
      /LISTING_FIT row for tall-set needs a measured bag without a row in backpack:0/,
    );
  });

  it("stops the build when a row's smaller views raise the band's phone zoom floor", () => {
    // Views at 0.8 of the scale draw below the other bags' smallest view, which would enlarge every card on a phone.
    expect(() => drawingScales([...others, model("low", [500])], { ...sets, low: fitted })).toThrow(
      /LISTING_FIT rows raise backpack:0's minimum zoom from [\d.]+ to [\d.]+/,
    );
  });

  it("stops the build for a row its set does not need", () => {
    expect(() => drawingScales([...others, model("fits", [400])], sets)).toThrow(
      /LISTING_FIT row for fits-set changes nothing: fits fits backpack:0's scale without it/,
    );
  });

  it("draws the views, their dimension lines and the ¾ at the row's sizes on every listing", () => {
    const models = [...others, tall];
    const scales = drawingScales(models, sets);
    const at = height(scales, tall, 500);
    const iso = Math.round(at * 1.02);
    for (const page of [
      () => <BackpacksPage models={models} drawings={sets} drawingScales={scales} />,
      () => (
        <BackpacksPage
          fabric={FABRIC_PAGES[0]}
          models={models}
          references={CATALOGUE.references}
          drawings={sets}
          drawingScales={scales}
        />
      ),
    ]) {
      const root = document.createElement("div");
      const dispose = render(page, root);
      expect(root.textContent).not.toContain("share one height scale");
      const card = root.querySelector('[data-model="tall"]');
      expect(card?.querySelector(".view-front img")?.getAttribute("height")).toBe(String(at));
      const widths = [...(card?.querySelectorAll(".view-front .dw svg") ?? [])].map((svg) => svg.getAttribute("width"));
      expect(widths).toContain(String(Math.round(((300 * at) / 500) * 10) / 10));
      expect(card?.querySelector(".view-iso img")?.getAttribute("height")).toBe(String(iso));
      dispose();
    }
    const css = listingGeometryCss(models, sets, scales);
    const rule = (slug: string) => css.match(new RegExp(`\\[data-model="${slug}"\\] \\.draw\\{[^}]*--ht:([\\d.]+)px`));
    expect(Number(rule("tall")?.[1])).toBe(viewSize(fitted.side, at).height);
    // The phone strip draws the ¾ at the row's height too, and every other bag's ¾ as before.
    expect(css).toContain(`[data-model="tall"] .draw .view-iso .im>:is(img,.drawing-space){height:${iso}px}`);
    expect(css).not.toMatch(/data-model="(short|mid)"\] \.draw \.view-iso/);
  });
});

describe("a drawing set's own ¾ height (LISTING_ISO)", () => {
  // Its ¾ is by far the widest, so without the row it sets the scale for every bag.
  const huge: DrawingSet = { front: view(70), side: view(50), back: view(70), iso: view(120) };
  const bags = [...others, model("huge", [500])];
  const all = { ...sets, huge };
  // The same drawings on a bag with no row.
  const plain = [...others, model("plain", [500])];
  const before = drawingScales(plain, { ...sets, plain: huge })["backpack:0"];

  it("keeps the scale and zoom floor the bag's ¾ sets without the row, and every front, side and back", () => {
    const scales = drawingScales(bags, all);
    expect(before?.pxPerMm).toBeLessThan(shared?.pxPerMm ?? 0);
    expect(scales["backpack:0"]).toEqual(before);
    const bag = model("huge", [500]);
    const listed = listingSet(bag, huge);
    expect(bagPxPerMm(scales, bag)).toBe(before?.pxPerMm);
    expect({ ...listed, iso: undefined }).toEqual({ ...huge, iso: undefined });
  });

  it("draws the ¾ at its share of the views' height, on the desktop and the phone strip", () => {
    const scales = drawingScales(bags, all);
    const bag = model("huge", [500]);
    const at = height(scales, bag, 500);
    const listed = listingSet(bag, huge);
    expect(viewSize(listed.iso as Drawing, listingViewHeight(listed, "iso", at)).height).toBe(Math.round(at * 0.95));
    expect(listingGeometry(bag, listed, at).isoHeight).toBe(Math.round(at * 0.95));
  });

  it("stops the build for a row that draws the ¾ as it was", () => {
    expect(() => drawingScales([...others, model("same", [500])], { ...sets, same: narrow })).toThrow(
      /LISTING_ISO row for same-set changes nothing/,
    );
  });

  it("stops the build for a row that would change the band's phone zoom floor", () => {
    expect(() => drawingScales([...others, model("tiny", [500])], { ...sets, tiny: narrow })).toThrow(
      /LISTING_ISO rows change backpack:0's minimum zoom/,
    );
  });

  it("stops the build for a ¾ its row makes too wide for the column", () => {
    expect(() => drawingScales([...others, model("broad", [500])], { ...sets, broad: wideBack })).toThrow(
      /drawings of broad are \d+ px wide .* wider than the 307 px column/,
    );
  });
});
