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
  listingSet,
  listingViewHeight,
  viewSize,
} from "../src/drawing-scale.ts";
import type { Drawing, DrawingSet } from "../src/drawings.ts";
import { ListingPage } from "../src/pages.tsx";
import { CATALOGUE } from "./fixtures.ts";

// Synthetic sets in the two tables: "tall" has a row; "fits" has a row it does not need.
vi.mock("../src/drawings.ts", async (original) => {
  const tables = await original<typeof import("../src/drawings.ts")>();
  return {
    ...tables,
    DRAWINGS: { ...tables.DRAWINGS, tall: "tall-set", fits: "fits-set", wide: "wide-set" },
    LISTING_FIT: {
      "tall-set": { views: 0.9, iso: 1.02 },
      "fits-set": { views: 0.9, iso: 0.7 },
      "wide-set": { views: 0.9, iso: 0.8 },
    },
  };
});

const base = CATALOGUE.models[0] as PublicModel;
const baseBuild = base.builds[0];
if (!baseBuild) throw new Error("Missing synthetic build");
const model = (slug: string, heights: readonly number[]): PublicModel => ({
  ...base,
  slug,
  category: "backpack",
  builds: heights.map((height, i) => ({
    ...baseBuild,
    slug: `${slug}-${i}`,
    weightGrams: 500 + 100 * i,
    capacityLitres: 30,
    dimensionsMm: { height, width: 300, depth: 200 },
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
      /drawings of wide are \d+ px wide at their LISTING_FIT sizes .* wider than the 307 px column/,
    );
  });

  it("stops the build when a pair is too wide where a filtered page draws another version", () => {
    const filtered = model("tall", [600]);
    expect(() => drawingScales([...others, tall], sets, DRAWING_BANDS, {}, [filtered])).toThrow(
      /drawings of tall are \d+ px wide where a listing draws its 600 mm version .* wider than the 307 px column/,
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
        <ListingPage
          models={models}
          section={CATALOGUE.section}
          references={CATALOGUE.references}
          drawings={sets}
          drawingScales={scales}
        />
      ),
    ]) {
      const root = document.createElement("div");
      const dispose = render(page, root);
      const card = root.querySelector('[data-model="tall"]');
      expect(card?.querySelector(".view-front img")?.getAttribute("height")).toBe(String(at));
      const widths = [...(card?.querySelectorAll(".view-front .dw svg") ?? [])].map((svg) => svg.getAttribute("width"));
      expect(widths).toContain(String(Math.round(((300 * at) / 500) * 10) / 10));
      expect(card?.querySelector(".view-iso img")?.getAttribute("height")).toBe(String(iso));
      dispose();
    }
    const css = listingGeometryCss(models, sets, scales);
    const rule = (slug: string) =>
      css.match(new RegExp(`\\[data-model="${slug}"\\] \\.listing-draw\\{[^}]*--ht:([\\d.]+)px`));
    expect(Number(rule("tall")?.[1])).toBe(viewSize(fitted.side, at).height);
    // The phone strip draws the ¾ at the row's height too, and every other bag's ¾ as before.
    expect(css).toContain(`[data-model="tall"] .listing-draw .view-iso .im>:is(img,.drawing-space){height:${iso}px}`);
    expect(css).not.toMatch(/data-model="(short|mid)"\] \.listing-draw \.view-iso/);
  });
});
