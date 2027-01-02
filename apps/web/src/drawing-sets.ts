import type { PublicBuild, PublicModel } from "@cj/schema";
import type { DrawingSet, PageSet } from "./drawings.ts";
import { formatCapacity } from "./format.ts";
import { litresOf, modelSummary, versionName } from "./view.ts";

type Row = Pick<PublicModel["drawings"][number], "version" | "expanded" | "state">;

/**
 * The name of a drawing row's set: the bag's slug for its own set,
 * `<slug>#<version>` for one true of that version only, `<slug>#expanded` for the bag at the size it expands to and
 * `<slug>#<state>` for the bag in another state.
 */
export const setKey = (slug: string, { version, expanded, state }: Row): string => {
  const of = expanded ? "expanded" : (state ?? version);
  return of ? `${slug}#${of}` : slug;
};

const versionKey = (model: PublicModel, build: PublicBuild | undefined): string =>
  setKey(model.slug, model.drawings.find(({ version }) => version && version === build?.slug) ?? {});

/** The set drawn wherever a bag has one drawing (a card, its sharing picture): that of the version the bag opens on. */
export const openingKey = (model: PublicModel): string =>
  model.drawings.some(({ version }) => version) ? versionKey(model, modelSummary(model).versions[0]) : model.slug;

/** One set of a bag that has several: what it shows, and the versions, by their place in the switch, it is true of. */
export interface DrawingPanelSet {
  key: string;
  set: PageSet | undefined;
  /** What tells it from the bag's other sets: its versions, its volume or its state. */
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

const volume = (build: PublicBuild) => formatCapacity(litresOf(build));

/** A bag's drawing sets, that of the version it opens on first; none for a bag with one set, true of every version. */
export function drawingPanels(
  model: PublicModel,
  sets: Readonly<Record<string, DrawingSet>> = {},
): readonly DrawingPanelSet[] {
  if (!model.drawings.some(({ version, expanded }) => version || expanded)) return [];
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
  return [
    ...panels.map((panel) => ({ ...panel, name: volume(only) })),
    { key, set: sets[key], name: volume(larger), builds: [larger], places: [1] },
  ];
}

/**
 * The sets a bag's own page draws: `drawingPanels`, then one for each state of the bag, which no list or card shows. A
 * state prints no size, because the bag's published ones are not of it.
 */
export function pagePanels(
  model: PublicModel,
  sets: Readonly<Record<string, DrawingSet>> = {},
  stateSets: Readonly<Record<string, PageSet>> = {},
): readonly DrawingPanelSet[] {
  const panels = drawingPanels(model, sets);
  const states = new Set(model.drawings.flatMap(({ state }) => state ?? []));
  const { versions } = modelSummary(model);
  const [only] = versions;
  if (!states.size || !only) return panels;
  const set = sets[model.slug];
  const name = set?.litres ? formatCapacity(set.litres) : volume(only);
  const own = { key: model.slug, set, name, builds: versions, places: [1] };
  return [
    ...(panels.length ? panels : [own]),
    ...[...states].map((state): DrawingPanelSet => {
      const key = setKey(model.slug, { state });
      // A volume keeps its figure and unit together, as `formatCapacity` does.
      const [, litres] = /^(\d+(?:\.\d+)?) L$/.exec(state) ?? [];
      const name = litres ? formatCapacity(Number(litres)) : state;
      const unsized = { ...only, dimensionsMm: null, dimensionsInches: null };
      return { key, set: stateSets[key], name, builds: [unsized], places: [1] };
    }),
  ];
}
