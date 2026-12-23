import type { PublicBuild, PublicModel } from "@cj/schema";
import { modelSummary } from "./view.ts";

export const LANDING_DESCRIPTION =
  "Bags & kit for EDC and travel, with specs, drawings, fabrics and reviews to help you choose.";

const SIZE_GROUPS = [
  { label: "Under 25 L", min: 0, max: 25 },
  { label: "25–29 L", min: 25, max: 30 },
  { label: "30 L and over", min: 30, max: Infinity },
] as const;

interface Pick {
  model: PublicModel;
  build: PublicBuild;
}

function pickMakers(candidates: readonly Pick[]): Pick[] {
  const makers = new Set<string>();
  return candidates
    .filter(({ model }) => {
      if (makers.has(model.brand)) return false;
      makers.add(model.brand);
      return true;
    })
    .slice(0, 3);
}

export function landingLineup(models: readonly PublicModel[], hasDrawing: (pick: Pick) => boolean) {
  const backpacks = models
    .filter((model) => model.category === "backpack" && model.builds.length > 0)
    .map((model) => {
      const { current } = modelSummary(model);
      const opening = current[0].weightGrams;
      const build = current.reduce((best, next) =>
        next.weightGrams === opening && next.capacityLitres > best.capacityLitres ? next : best,
      );
      return { model, build };
    })
    .sort(
      (a, b) =>
        a.build.weightGrams - b.build.weightGrams ||
        b.build.capacityLitres - a.build.capacityLitres ||
        a.model.slug.localeCompare(b.model.slug, "en"),
    );

  let complete = true;
  const groups = SIZE_GROUPS.flatMap(({ label, min, max }) => {
    const candidates = backpacks.filter(({ build }) => build.capacityLitres >= min && build.capacityLitres < max);
    const ideal = pickMakers(candidates);
    // Until a pick has signed-off art, keep the lightest approved candidate available for its size.
    const shown = pickMakers(candidates.filter(hasDrawing));
    // A bag that opens on a heavier version, the one with photos, is placed by that weight.
    const heavier = candidates.some(({ model, build }) => build.weightGrams > modelSummary(model).weight[0].value);
    // Ask the owner before this heading can call a line-up with a discontinued bag the lightest (D746).
    const former = shown.some(({ model }) => !modelSummary(model).onSale);
    if (heavier || former || ideal.some((pick, i) => shown[i] !== pick)) complete = false;
    return shown.length ? [{ label, shown }] : [];
  });
  return {
    groups,
    heading: `${complete ? "The lightest" : "Light"} backpacks by size, one per maker`,
  };
}
