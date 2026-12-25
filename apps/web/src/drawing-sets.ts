import type { PublicBuild, PublicModel } from "@cj/schema";
import type { DrawingSet } from "./drawings.ts";
import { formatCapacity } from "./format.ts";
import { modelSummary, versionName } from "./view.ts";

type Row = Pick<PublicModel["drawings"][number], "versions" | "expanded">;

/**
 * The name of a drawing row's set in `DRAWINGS` and among the loaded sets: the bag's slug for its own set,
 * `<slug>#<version>` for one true of some versions only (the first it names) and `<slug>#expanded` for the bag at the
 * size it expands to.
 */
export const setKey = (slug: string, { versions, expanded }: Row): string =>
  expanded ? `${slug}#expanded` : versions ? `${slug}#${versions[0]}` : slug;

const versionKey = (model: PublicModel, build: PublicBuild | undefined): string =>
  setKey(model.slug, model.drawings.find(({ versions }) => build && versions?.includes(build.slug)) ?? {});

/** The set drawn wherever a bag has one drawing (a card, its sharing picture): that of the version the bag opens on. */
export const openingKey = (model: PublicModel): string =>
  model.drawings.some(({ versions }) => versions) ? versionKey(model, modelSummary(model).versions[0]) : model.slug;

/** One set of a bag that has several: what it shows, and the versions, by their place in the switch, it is true of. */
export interface DrawingPanelSet {
  key: string;
  set: DrawingSet | undefined;
  /** What tells it from the bag's other sets: its versions, or its volume. */
  name: string;
  /** The versions drawn. For the expanded bag, the version at that size. */
  builds: readonly PublicBuild[];
  places: readonly number[];
}

/** The version as it measures at the size it expands to. */
function expandedBuild(build: PublicBuild): PublicBuild | undefined {
  const { litres, size } = build.expandsTo ?? {};
  if (litres === undefined || !size) return undefined;
  return {
    ...build,
    capacityLitres: litres,
    dimensionsMm: size.mm,
    dimensionsInches: size.inches,
    dimensionsSource: size.source,
    converted: { ...build.converted, dimensions: false },
  };
}

/** A bag's drawing sets, that of the version it opens on first; none for a bag with one set, true of every version. */
export function drawingPanels(
  model: PublicModel,
  sets: Readonly<Record<string, DrawingSet>> = {},
): readonly DrawingPanelSet[] {
  if (!model.drawings.some(({ versions, expanded }) => versions || expanded)) return [];
  const { versions } = modelSummary(model);
  const keys = versions.map((build) => versionKey(model, build));
  const panels = [...new Set(keys)].map((key): DrawingPanelSet => {
    const builds = versions.filter((_, i) => keys[i] === key);
    return {
      key,
      set: sets[key],
      name: builds.map(versionName).join(", "),
      builds,
      places: builds.map((build) => versions.indexOf(build) + 1),
    };
  });
  const [only] = versions;
  const larger = expandedBuild(only);
  if (!larger) return panels;
  const key = setKey(model.slug, { expanded: true });
  const volume = (build: PublicBuild) => formatCapacity(build.capacityLitres);
  return [
    ...panels.map((panel) => ({ ...panel, name: volume(only) })),
    { key, set: sets[key], name: volume(larger), builds: [larger], places: [1] },
  ];
}
