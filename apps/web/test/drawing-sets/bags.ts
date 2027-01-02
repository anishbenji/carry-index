import type { PublicBuild, PublicModel } from "@cj/schema";
import { CATALOGUE } from "../fixtures.ts";
import { PHOTO } from "../photo-fixture.ts";

/*
 * Made-up bags for the two cases one drawing set cannot show: a limited version with a mark of its own (the pouches, one
 * without photos whose limited version is drawn by its front alone), and one version that rolls open to a larger size
 * (the packs). The duffel adds states: a larger volume drawn by its ¾ alone, and the bag worn on the back. The zip pack
 * adds the side alone at each volume its zips open to. The flat duffel has its straps on its base, so its back is drawn
 * lying down. The fold tote has only a front and a back, drawn fuller than the least it holds, a ¾ alone of it
 * partly rolled, and a front alone of it full. No real bag, figure or drawing is copied.
 */

type Size = readonly [height: number, width: number, depth: number];
export const VIEWS = ["front", "side", "back", "three-quarter", "open"] as const;
const source = { name: "Example Maker", url: "https://www.example.com/products/sets", checked: "2026-12-20" };
const oneDecimal = (mm: number) => Math.round((mm / 25.4) * 10) / 10;
const millimetres = ([height, width, depth]: Size) => ({ height, width, depth });
const inches = ([height, width, depth]: Size) => ({
  height: oneDecimal(height),
  width: oneDecimal(width),
  depth: oneDecimal(depth),
});

const [, single] = CATALOGUE.models as [PublicModel, PublicModel];
const [plain] = single.builds as [PublicBuild];

interface MadeUpSet {
  code: string;
  size: Size;
  views?: readonly (typeof VIEWS)[number][];
  /** Its back is drawn lying down, in units of its own. */
  lying?: true;
  /** How full it is drawn, in litres (`volume` in `measures.json`). */
  volume?: number;
}
/** Each drawing set, by its key (`setKey`): its folder, the size it is drawn at and, when not all, its views. */
export const SETS: Readonly<Record<string, MadeUpSet>> = {
  "example-edition-pouch": { code: "example-pouch", size: [150, 220, 50] },
  "example-edition-pouch#example-edition-pouch-white": { code: "example-pouch-white", size: [150, 220, 50] },
  "example-front-pouch": { code: "example-front", size: [150, 220, 50] },
  "example-front-pouch#example-front-pouch-white": {
    code: "example-pouch-front",
    size: [150, 220, 50],
    views: ["front"],
  },
  "example-roll-pack": { code: "example-roll", size: [440, 310, 130] },
  "example-roll-pack#expanded": { code: "example-roll-open", size: [620, 310, 210] },
  "example-roll-pack-plain": { code: "example-plain", size: [440, 310, 130] },
  "example-roll-pack-plain#expanded": { code: "example-plain-open", size: [620, 310, 210] },
  "example-cinch-duffel": { code: "example-cinch", size: [240, 400, 240], views: ["front", "three-quarter"] },
  "example-cinch-duffel#36 L": { code: "example-cinch-36l", size: [240, 700, 240], views: ["three-quarter"] },
  "example-cinch-duffel#Backpack": {
    code: "example-cinch-backpack",
    // Two of its views fit beside each other only in the room a height line would take.
    size: [560, 250, 510],
    views: ["front", "side", "back", "three-quarter"],
  },
  "example-flat-duffel": { code: "example-flat", size: [300, 600, 280], lying: true },
  "example-fold-tote": { code: "example-fold", size: [400, 340, 150], views: ["front", "back"], volume: 45 },
  "example-fold-tote#Partly rolled": { code: "example-fold-rolled", size: [500, 340, 150], views: ["three-quarter"] },
  "example-fold-tote#70 L": { code: "example-fold-70l", size: [600, 340, 150], views: ["front"] },
  "example-zip-pack": { code: "example-zip", size: [500, 330, 180] },
  "example-zip-pack#38 L": { code: "example-zip-38l", size: [500, 330, 230], views: ["side"] },
  "example-zip-pack#46 L": { code: "example-zip-46l", size: [500, 330, 280], views: ["side"] },
  // Not one of the bag's own rows: a level with an open view beside its side.
  "example-zip-pack#52 L": { code: "example-zip-52l", size: [500, 330, 310], views: ["side", "open"] },
};
/** How long each state is drawn, in mm, by its folder. */
export const LENGTHS: Readonly<Record<string, number>> = {
  "example-cinch-36l": 700,
  "example-cinch-backpack": 560,
  "example-fold-rolled": 500,
  "example-fold-70l": 600,
  "example-zip-38l": 500,
  "example-zip-46l": 500,
  "example-zip-52l": 500,
};

const rows = (key: string, only: Pick<PublicModel["drawings"][number], "version" | "expanded" | "state"> = {}) =>
  (SETS[key]?.views ?? VIEWS).map((view) => {
    const { code = "" } = SETS[key] ?? {};
    const file = `drawings/${code}/sketch/${code}-sketch-${view === "three-quarter" ? "iso" : view}.svg`;
    return { view, file, ...(view === "open" && { label: "Inside" }), ...only };
  });

function version(
  slug: string,
  name: string,
  shortName: string,
  grams: number,
  litres: number,
  size: Size,
): PublicBuild {
  return {
    ...plain,
    slug,
    name,
    shortName,
    brand: "Example Maker",
    weightGrams: grams,
    capacityLitres: litres,
    gramsPerLitre: Math.round((grams / litres) * 10) / 10,
    imperialWeight: { pounds: Math.round(grams / 4.536) / 100, asPrinted: null, converted: true },
    dimensionsMm: millimetres(size),
    dimensionsInches: { ...inches(size), converted: true },
    converted: { weight: false, dimensions: false },
    weightSource: source,
    dimensionsSource: source,
    otherBuilds: [],
  };
}

const photo = (n: number, versions: readonly PublicBuild[]): NonNullable<PublicModel["photos"]>[number] => {
  const path = (width: number, format: string) => `/photos/example-maker/sets-${n}-ba7816bf-${width}.${format}`;
  const names = versions.map((b) => ({ slug: b.slug, name: b.shortName ?? b.name }));
  return {
    ...PHOTO,
    paths: {
      avif: path(640, "avif"),
      webp: path(640, "webp"),
      avif_large: path(1000, "avif"),
      webp_large: path(1000, "webp"),
    },
    alt: `Synthetic bag, view ${n}`,
    caption: `Synthetic view ${n}`,
    viewer_caption: `Synthetic view ${n}`,
    tile_label: names.map(({ name }) => name).join(", "),
    versions: names,
  };
};

const pouchSize: Size = [150, 220, 50];
const black = version("example-edition-pouch-black", "Example Edition Pouch Black", "Black", 180, 1.5, pouchSize);
const white: PublicBuild = {
  ...version("example-edition-pouch-white", "Example Edition Pouch White", "White edition", 195, 1.5, pouchSize),
  limited: true,
};
// The third version is of the bag's own set but deeper, so its depth label has a place of its own in the switch.
const olive = version("example-edition-pouch-olive", "Example Edition Pouch Olive", "Olive", 210, 1.5, [150, 220, 60]);

const pouch: PublicModel = {
  ...single,
  slug: "example-edition-pouch",
  name: "Example Edition Pouch",
  brand: "Example Maker",
  category: "pouch",
  carryModes: [],
  builds: [black, white, olive],
  drawings: [
    ...rows("example-edition-pouch"),
    ...rows("example-edition-pouch#example-edition-pouch-white", { version: white.slug }),
  ],
  photos: [photo(1, [black, olive]), photo(2, [white]), photo(3, [white])],
};

const [frontBlack, frontWhite] = [black, white].map((build) => ({
  ...build,
  slug: build.slug.replace("edition", "front"),
  name: build.name.replace("Edition", "Front"),
})) as [PublicBuild, PublicBuild];
const { photos: _, ...unphotographed } = pouch;
const frontPouch: PublicModel = {
  ...unphotographed,
  slug: "example-front-pouch",
  name: "Example Front Pouch",
  builds: [frontBlack, frontWhite],
  drawings: [
    ...rows("example-front-pouch"),
    ...rows("example-front-pouch#example-front-pouch-white", { version: frontWhite.slug }),
  ],
};

const closed: Size = [440, 310, 130];
const opened: Size = [620, 310, 210];
function roll(slug: string, name: string): PublicModel {
  const build: PublicBuild = {
    ...version(slug, name, name, 1200, 18, closed),
    expandsTo: {
      litres: 40,
      source,
      size: { mm: millimetres(opened), inches: { ...inches(opened), converted: true }, source },
    },
  };
  return {
    ...single,
    slug,
    name,
    brand: "Example Maker",
    builds: [build],
    drawings: [...rows(slug), ...rows(`${slug}#expanded`, { expanded: true })],
  };
}
const pack = roll("example-roll-pack", "Example Roll Pack");
const packWithPhotos = { ...pack, photos: [photo(4, pack.builds), photo(5, pack.builds)] };

export const SET_BAGS: readonly PublicModel[] = [
  packWithPhotos,
  roll("example-roll-pack-plain", "Example Roll Pack Plain"),
  pouch,
  frontPouch,
];

const duffel = "example-cinch-duffel";
export const STATE_BAG: PublicModel = {
  ...single,
  slug: duffel,
  name: "Example Cinch Duffel",
  brand: "Example Maker",
  builds: [
    {
      ...version(duffel, "Example Cinch Duffel", "Example Cinch Duffel", 700, 20, [240, 400, 240]),
      expandsTo: { litres: 36, source },
    },
  ],
  drawings: [
    ...rows(duffel),
    ...rows(`${duffel}#36 L`, { state: "36 L" }),
    ...rows(`${duffel}#Backpack`, { state: "Backpack" }),
  ],
};
/** The same duffel without its states. */
export const STATELESS_BAG: PublicModel = { ...STATE_BAG, drawings: STATE_BAG.drawings.filter(({ state }) => !state) };

const flat = "example-flat-duffel";
const flatBuild = version(flat, "Example Flat Duffel", "Flat", 900, 50, [300, 600, 280]);
/** Two versions of one set, which differ only in depth. It is on the pouches' list, whose bags have several versions. */
export const FLAT_BAG: PublicModel = {
  ...single,
  slug: flat,
  name: "Example Flat Duffel",
  brand: "Example Maker",
  category: "pouch",
  carryModes: [],
  builds: [flatBuild, version(`${flat}-slim`, "Example Flat Duffel Slim", "Slim", 950, 43, [300, 600, 240])],
  drawings: rows(flat),
};

const fold = "example-fold-tote";
export const FRONT_BACK_BAG: PublicModel = {
  ...single,
  slug: fold,
  name: "Example Fold Tote",
  brand: "Example Maker",
  category: "pouch",
  carryModes: [],
  builds: [
    {
      ...version(fold, "Example Fold Tote", "Example Fold Tote", 600, 30, [400, 340, 150]),
      expandsTo: { litres: 70, source },
    },
  ],
  drawings: [
    ...rows(fold),
    ...rows(`${fold}#Partly rolled`, { state: "Partly rolled" }),
    ...rows(`${fold}#70 L`, { state: "70 L" }),
  ],
};

const zip = "example-zip-pack";
export const LEVELS_BAG: PublicModel = {
  ...single,
  slug: zip,
  name: "Example Zip Pack",
  brand: "Example Maker",
  builds: [version(zip, "Example Zip Pack", "Example Zip Pack", 1300, 30, [500, 330, 180])],
  drawings: [...rows(zip), ...["38 L", "46 L"].flatMap((state) => rows(`${zip}#${state}`, { state }))],
};

/** The same bags as the site can hold them today: one set each, and the larger volume without its size. */
export const ONE_SET_BAGS: readonly PublicModel[] = SET_BAGS.map((model) => ({
  ...model,
  drawings: model.drawings.filter(({ version, expanded }) => !version && !expanded),
  builds: model.builds.map(({ expandsTo, ...build }) => ({
    ...build,
    ...(expandsTo && { expandsTo: { litres: expandsTo.litres, source: expandsTo.source } }),
  })),
}));

/** A placeholder sketch whose body fills its frame, so it needs no body box: 1 unit is 1 mm. */
export function sketch(key: string, view: string): string {
  const { code = "", size = [1, 1, 1], lying } = SETS[key] ?? {};
  const [h, w, d] = lying && view === "back" ? [1.5 * size[2], 1.5 * size[1], 1.5 * size[0]] : size;
  const across = { side: d, iso: Math.round(w + d / 2), open: Math.round(w * 1.2) }[view] ?? w;
  const line = (d: string) => `<path d="${d}" fill="none" stroke="#111111" stroke-width="3"/>`;
  const box = (x: number, y: number, r: number, b: number) => `M${x} ${y}L${r} ${y}L${r} ${b}L${x} ${b}Z`;
  const inset = Math.round(Math.min(across, h) / 6);
  const mark =
    code.endsWith("-white") && view !== "side" ? line(`M${inset} ${h - inset}L${across - inset} ${inset}`) : "";
  const rolls = code.startsWith("example-roll") && view !== "open" ? line(`M2 ${inset}L${across - 2} ${inset}`) : "";
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${across} ${h}">` +
    line(box(2, 2, across - 2, h - 2)) +
    line(box(inset, Math.round(h / 2), across - inset, h - inset)) +
    `${mark}${rolls}</svg>`
  );
}
