import type { PublicModel } from "@cj/schema";
import type { DrawingPanelSet } from "./drawing-sets.ts";
import { openingKey, setKey } from "./drawing-sets.ts";
import type { Drawing, DrawingSet, ListingFit } from "./drawings.ts";
import { DRAWINGS, LISTING_FIT, LISTING_ISO } from "./drawings.ts";
import { TYPE_GROUPS } from "./routes.ts";
import { modelSummary } from "./view.ts";

/** Exclusive upper edges in litres; unlisted types also have one band. Owner decision D237. */
export const DRAWING_BANDS: Readonly<Partial<Record<PublicModel["category"], readonly number[]>>> = {
  backpack: [],
  sling: [3, 6, 12],
  duffel: [],
};
/** A slug can join a named band within its type, or use an owner-chosen px/mm factor. */
export const DRAWING_OVERRIDES: Readonly<Partial<Record<string, string | number>>> = {};

/** Smallest current backpack side view: 163px at the old reference scale, 122.25px at 320px (rounded down). */
export const DRAWING_MIN_HEIGHT = 122;
/** Slings', duffels', pouches' and wash bags' own minimums, so the short ones fit the scale their type shares (owner
 *  decisions, 19, 21, 22, 25 and 26 Dec 2026; hip packs take the slings' and weekenders the duffels', whose lists they
 *  share, and wash bags the pouches'). */
const CATEGORY_MIN_HEIGHT: Readonly<Partial<Record<PublicModel["category"], number>>> = {
  sling: 90,
  "hip-pack": 90,
  duffel: 75,
  weekender: 75,
  pouch: 60,
  "dopp-kit": 60,
};
export const drawingMinHeight = (category: PublicModel["category"]): number =>
  CATEGORY_MIN_HEIGHT[category] ?? DRAWING_MIN_HEIGHT;
/** 23.5rem column minus padding, ruler clearance and pair gap, at the 16px reference font. */
export const DRAWING_PAIR_WIDTH = 307;
export const DRAWING_ISO_GAP = 8;
export type DrawingScales = Readonly<Partial<Record<string, { pxPerMm: number; minimumZoom: number }>>>;
type Bands = Partial<Record<PublicModel["category"], readonly number[]>>;
type Overrides = Readonly<Partial<Record<string, string | number>>>;

export function drawingBand(
  model: PublicModel,
  bands: Bands = DRAWING_BANDS,
  overrides: Overrides = DRAWING_OVERRIDES,
): string {
  const override = overrides[model.slug];
  if (typeof override === "number") return `${model.category}:override:${model.slug}`;
  if (typeof override === "string") {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(override)) throw new Error("Invalid drawing band name");
    return `${model.category}:${override}`;
  }
  const edges = bands[model.category] ?? [];
  if (edges.some((edge, i) => !Number.isFinite(edge) || edge <= (edges[i - 1] ?? 0)))
    throw new Error("Drawing band edges must be positive and increasing");
  const sizes = model.builds.flatMap((build) => build.capacityLitres ?? []);
  // Without a volume it is in no size band, so where its type has them it keeps a scale of its own.
  if (edges.length > 0 && sizes.length === 0) return `${model.category}:not-stated`;
  const litres = Math.max(...sizes);
  const index = edges.findIndex((edge) => litres < edge);
  return `${model.category}:${index < 0 ? edges.length : index}`;
}

export function drawingViews(set: DrawingSet | undefined): [string, Drawing][] {
  const order: Readonly<Partial<Record<string, number>>> = { front: 0, side: 1, back: 2, iso: 4 };
  const { open, packed, ...views } = set ?? {};
  return Object.entries(views)
    .filter((entry): entry is [string, Drawing] => entry[1] !== undefined)
    .sort(([a], [b]) => (order[a] ?? 3) - (order[b] ?? 3));
}

/** The views in their committed frames (`Drawing.framed`), which every size is still fitted to. */
export function framedSet(set: DrawingSet): DrawingSet;
export function framedSet(set: DrawingSet | undefined): DrawingSet | undefined;
export function framedSet(set: DrawingSet | undefined): DrawingSet | undefined {
  if (!set) return undefined;
  const framed = drawingViews(set).flatMap(([view, { framed, isoHeight }]) =>
    framed ? [[view, { ...framed, ...(isoHeight !== undefined && { isoHeight }) }]] : [],
  );
  return { ...set, ...Object.fromEntries(framed) };
}

/**
 * All cards and rulers use the same rounded geometry, including each drawing's body correction. The box is a whole
 * number of pixels, so layout never moves by a fraction of one; the drawing is fitted into it by its height
 * (`object-fit: contain`, card.css), which lands every body within half a pixel of its true height. The width is
 * rounded up so the height always binds: fitted by a rounded width, a tall, narrow view's height moved by up to half a
 * pixel times its height over width (0.8 px for a 0.62 view), enough to set bodies a pixel apart.
 */
export function viewSize(drawing: Drawing, heightPx: number): { width: number; height: number } {
  const height = Math.round(heightPx * (drawing.scale ?? 1));
  return { width: Math.ceil((height * drawing.width) / drawing.height - 1e-9), height };
}

/** One of a tilted view's lines: its middle, in px from the image's top left, and its label's turn in degrees. */
export interface TiltedLine {
  x: number;
  y: number;
  turn: number;
}

/**
 * Where a tilted view's lines run, at the height a level view's height line has at `heightPx`: the width line under the
 * bag along its long edge, the height line square to it past the bag's lower end, each label outside its line. `room` is
 * how far the lines pass the image. Undefined for a level view.
 */
export function tiltedLines(
  drawing: Drawing,
  heightPx: number,
): { width: TiltedLine; height: TiltedLine; room: { left: number; right: number; bottom: number } } | undefined {
  const { tilt } = drawing;
  if (!tilt) return undefined;
  const image = viewSize(drawing, heightPx);
  const cos = Math.cos((tilt.angle * Math.PI) / 180);
  const sin = Math.sin((tilt.angle * Math.PI) / 180);
  // From a point seen level, px from the image's middle, back to the image as drawn.
  const drawn = (along: number, down: number) => ({
    x: image.width / 2 + along * cos - down * sin,
    y: image.height / 2 + along * sin + down * cos,
  });
  const lower = Math.sign(tilt.angle);
  const middle = tilt.middle * image.height;
  const base = tilt.base * image.height;
  const reach = (tilt.span * heightPx) / 2;
  // In shares of the bag's height, so a small drawing keeps its proportions. A sling's strap ends pass its stated width.
  const under = base + 0.1 * heightPx;
  const beside = middle + lower * (reach + 0.2 * heightPx);
  const ends = [
    drawn(middle - reach, under),
    drawn(middle + reach, under),
    drawn(beside, base - heightPx),
    drawn(beside, base),
  ];
  const past = (by: readonly number[]) => Math.ceil(Math.max(0, ...by));
  return {
    width: { ...drawn(middle, under), turn: tilt.angle },
    height: { ...drawn(beside, base - heightPx / 2), turn: tilt.angle - lower * 90 },
    room: {
      left: past(ends.map(({ x }) => -x)),
      right: past(ends.map(({ x }) => x - image.width)),
      bottom: past(ends.map(({ y }) => y - image.height)),
    },
  };
}

/** The width a view takes in its row: its image's, and what a tilted view's lines add beside it. */
export function viewWidth(drawing: Drawing, heightPx: number): number {
  const room = tiltedLines(drawing, heightPx)?.room;
  return viewSize(drawing, heightPx).width + (room ? room.left + room.right : 0);
}

/**
 * The desktop ¾ view's painted height as a multiple of the to-scale views' mean painted height. Owner, 12 Dec 2026:
 * 1 until the owner says otherwise. The phone strip sizes its ¾ to the side view's footprint (`stripIsoHeight`).
 */
export const DESKTOP_ISO_HEIGHT = 1;

/** How tall a view's whole committed frame stands when its trimmed drawing is painted, in whole px, at `heightPx`. */
const framedHeight = (drawing: Drawing, heightPx: number): number =>
  viewSize(drawing, heightPx).height * (drawing.framed ? (drawing.framed.scale ?? 1) / (drawing.scale ?? 1) : 1);

function listingHeight(views: readonly [string, Drawing][], key: string, height: number): number {
  if (key !== "iso") return height;
  const iso = views.find(([view]) => view === "iso")?.[1];
  const scaled = views.filter(([view]) => ["front", "side", "back"].includes(view));
  if (!iso || !scaled.length) return height;
  if (iso.isoHeight !== undefined) return height * iso.isoHeight;
  const mean = scaled.reduce((sum, [, view]) => sum + framedHeight(view, height), 0) / scaled.length;
  return (mean * DESKTOP_ISO_HEIGHT) / ((iso.framed ?? iso).scale ?? 1);
}

/** Desktop perspective matches the other views’ mean visual height; the phone's strip has its own (`stripIsoHeight`). */
export function listingViewHeight(set: DrawingSet | undefined, key: string, height: number): number {
  return listingHeight(drawingViews(set), key, height);
}

/**
 * The gap, width line and label under a view on the phone's strip, 28 px, in the drawings' own px at the zoom of a
 * 390 px phone (`--z`, listing.css).
 */
const STRIP_LINE = 32;

/**
 * The height a listing ¾ is drawn at on the phone's strip: the side view's drawing and width line together, with the
 * room its row's hanging straps take, or its own where its bag has one (`LISTING_FIT`, `LISTING_ISO`).
 */
export function stripIsoHeight(set: DrawingSet, height: number): number {
  const { front, side, back, iso } = set;
  if (iso?.isoHeight !== undefined) return listingViewHeight(set, "iso", height);
  const beside = side ?? front;
  const lowest = Math.max(...[front, side, back].map((view) => (view ? viewHang(view, height) : 0)));
  return framedHeight(beside, height) + STRIP_LINE + lowest - viewHang(beside, height);
}

/** How far a view's ink hangs under its body's base at `heightPx`, in px: 0 for a ¾ or a tilted view. */
export const viewHang = (drawing: Drawing, heightPx: number): number =>
  Math.round(((drawing.below ?? 0) * viewSize(drawing, heightPx).height) / drawing.height);

/** How far a view's body middle is from its left edge at `heightPx`, in px: half its width where none is measured. */
export function viewMiddle(drawing: Drawing, heightPx: number): number {
  const { width, height } = viewSize(drawing, heightPx);
  // The image keeps its shape inside a width rounded up (`viewSize`), so its ink starts half the difference in.
  const px = height / drawing.height;
  return (width - drawing.width * px) / 2 + (drawing.middle ?? drawing.width / 2) * px;
}

/**
 * How rows that stand one above the other, each starting with a front or a back, share one body middle: `pad` is the
 * width that moves a centred row by half as much, to the right when positive, and `line` how much further left than its
 * view the row's height line stands, to share the widest view's. A row too wide for its `room` moves as far as it can.
 * A stack of single views (`alone`) puts their bodies in the middle of the room; rows of two are centred whole. Where the
 * page can leave as little as `least`, a line goes no further left than that allows.
 */
export function stackRows(
  rows: readonly { left: number; width: number }[],
  room: number,
  alone: boolean,
  least = room,
): { pad: number; line: number }[] {
  // All from the middle of the room, where each row is centred: its body's middle, and how far that can move either way.
  const centred = rows.map(({ left, width }) => ({
    width,
    at: left - width / 2,
    spare: Math.max(0, room - width) / 2,
  }));
  const from = Math.max(...centred.map(({ at, spare }) => at - spare));
  const to = Math.min(...centred.map(({ at, spare }) => at + spare));
  const middle = alone && from <= to ? Math.min(to, Math.max(from, 0)) : (from + to) / 2;
  const within = (move: number, spare: number) => Math.min(spare, Math.max(-spare, move));
  const moved = centred.map(({ width, at, spare }) => ({ width, move: within(middle - at, spare) }));
  const leftmost = Math.min(...moved.map(({ width, move }) => move - width / 2));
  return moved.map(({ width, move }) => {
    const beside = Math.max(0, least - width) / 2;
    const line = Math.min(move - width / 2 - leftmost, beside + within(move, beside));
    return { pad: Math.round(2 * move), line: Math.round(line) };
  });
}

/**
 * The px height a listing card draws a set's to-scale views at, for a version `mm` tall: one function for the cards and
 * the build's checks, so the build checks the whole pixels a card draws.
 */
export function listingDrawHeight(set: DrawingSet | undefined, mm: number, pxPerMm: number): number {
  return Math.round(mm * pxPerMm) || unscaledDrawingHeight(set);
}

/** A view's box on a listing card, `heightPx` being the set's `listingDrawHeight`. */
export function listingViewBox(
  set: DrawingSet | undefined,
  key: string,
  drawing: Drawing,
  heightPx: number,
): { width: number; height: number } {
  return viewSize(drawing, listingViewHeight(set, key, heightPx));
}

export const stackedViews = (model: PublicModel, groups = TYPE_GROUPS) =>
  groups.some((group) => group.drawingScale === "common" && group.types.includes(model.category));

function widestPair(views: readonly [string, Drawing][], height: number, stacked = false): number {
  const width = (key: string, view: Drawing) => viewWidth(view, listingHeight(views, key, height));
  if (stacked) return Math.max(0, ...views.map(([key, view]) => width(key, view)));
  let max = 0;
  for (let i = 0; i < views.length; i += 2)
    max = Math.max(
      max,
      views.slice(i, i + 2).reduce((sum, [key, view]) => sum + width(key, view), 0) +
        (views.slice(i, i + 2).length === 2 && views.slice(i, i + 2).some(([key]) => key === "iso")
          ? DRAWING_ISO_GAP
          : 0),
    );
  return max;
}

/** The height in CSS pixels of the bag's body in a bag page's drawings, the most `bagLayout` gives a bag. */
export const BAG_DRAWING_HEIGHT = 160;
/*
 * What each row of a bag page's drawings leaves its views in the narrowest panel, 328 px at 16 px text, after its padding
 * and gaps (gallery.css, bag.css). Those are in rem, so the panel's phone zoom (gallery.css, bag.css) shrinks the
 * whole panel by as much as larger text widens them, and these widths hold at any text size.
 */
/** The front and side side by side: less 2rem and 0.75rem padding and a 0.375rem gap. */
export const PAIR_ROOM = 278;
/** A wide bag's front on its own row: less 2rem and 0.75rem padding. */
export const FRONT_ROOM = 284;
/** A wide bag's side and back: less the same padding and the 1.75rem gap that holds the back's height line. */
const SIDE_BACK_ROOM = 256;
/**
 * How far into the right padding of each of those rows, 0.75rem, a width line longer than its view may end: all but 4 px.
 * The page shrinks a panel beside photos, on a phone to 0.77 of its size, so 4 px keeps about 3 px on screen. A line that
 * still comes out under 3 px is refused by e2e/photos.spec.ts.
 */
const ROW_END = 12 - 4;
/** A wide bag's ¾ on its own row: less 1.75rem and 0.75rem padding. */
const ISO_ROOM = 288;

/**
 * How large a wide bag's ¾ reads beside its front (D395), as `isoPresence` measures it, unless its set has its own
 * (`ISO_PRESENCE`, drawings.ts). Owner, 16 Dec 2026: about as big as the bag in the other views, or a little bigger; the
 * rule and its 1.10 are from the review of 16 Dec 2026, which found that area matched what a reader sees and height did
 * not.
 */
export const WIDE_ISO_PRESENCE = 1.1;

/** The area a view's box covers drawn at `heightPx`. */
function boxArea(drawing: Drawing, heightPx: number): number {
  const { width, height } = viewSize(drawing, heightPx);
  return width * height;
}

/**
 * How large the ¾ reads beside the to-scale views: the area of its box over the front's, each as drawn. The boxes stand
 * for the ink only while the front and ¾ are framed alike, since the optimiser keeps each input viewBox: a padded ¾, or
 * a raised strap that widens its box, makes the ¾ read small, and ISO_PRESENCE corrects that set. The front, not the
 * back: a back's straps widen its box with little bag in it.
 */
export function isoPresence(set: DrawingSet, heightPx: number, isoHeightPx: number): number {
  return set.iso ? boxArea(set.iso, isoHeightPx) / boxArea(set.front, heightPx) : 0;
}

/** How a bag page lays out its drawings: the to-scale views' height, and the height passed to the ¾ (`viewSize`). */
export interface BagLayout {
  /**
   * Three rows (D395): the front, then the side and back on one base line, then the ¾. Otherwise two: the front and
   * side, then the back and ¾.
   */
  wide: boolean;
  height: number;
  isoHeight: number;
}

/**
 * Whether the width line of a row's last view, a front or back, has its right end inside the row's padding, as far as
 * `ROW_END`: `spare` is what the row's views leave of its room, half of it on each side.
 */
const lineFits = (last: Drawing | undefined, heightPx: number, spare: number): boolean =>
  !last?.reach || last.reach * heightPx - (viewSize(last, heightPx).width + spare) / 2 <= ROW_END;

/**
 * A bag page's drawing layout. A bag whose front and side fit side by side at `BAG_DRAWING_HEIGHT` keeps two rows at
 * that height, its ¾ as tall as the back's painted body (the front's in a set without a back) plus the strap clearance,
 * width line and label (28 px) and the room for what hangs far below the back's body, or as tall as the
 * bag where no size is given; the ¾ then yields any space the back leaves short (bag.css). A wider bag gets three rows,
 * at the greatest height to 160 at which its front, and its side and back, fit their rows, so no view is narrowed, and
 * at which the right end of the front's and back's width lines keeps its room (`lineFits`). A line's left end and a
 * side's depth line are not counted: e2e/photos.spec.ts refuses a live bag with under 3 px beside either end of any
 * line. Its ¾ is sized so that `isoPresence` comes to its set's presence, as far as its row allows. `most` takes the place
 * of `BAG_DRAWING_HEIGHT` for a set drawn to another's scale (`panelLayouts`).
 */
export function bagLayout(drawings: DrawingSet | undefined, dims: boolean, most = BAG_DRAWING_HEIGHT): BagLayout {
  const set = framedSet(drawings);
  const width = (drawing: Drawing | undefined, height: number) => (drawing ? viewWidth(drawing, height) : 0);
  let height = most;
  if (!set || (set.side && width(set.front, height) + width(set.side, height) <= PAIR_ROOM)) {
    const back = set?.back ?? set?.front;
    const painted = back ? viewSize(back, height).height : 0;
    const hang = painted * (back?.drop ?? 0);
    // What hangs less than 14.8 px below the body fits the room the 28 px already leave.
    const isoHeight =
      back && dims ? Math.round(painted - hang) + 28 + (hang > 14.8 ? Math.ceil(hang - 10) : 0) : height;
    return { wide: false, height, isoHeight };
  }
  const rows = [
    { views: [set.front], room: FRONT_ROOM },
    { views: [set.side, set.back], room: set.side ? SIDE_BACK_ROOM : FRONT_ROOM },
  ];
  const fits = (height: number) =>
    rows.every(({ views, room }) => {
      const spare = room - views.reduce((sum, view) => sum + width(view, height), 0);
      return spare >= 0 && lineFits(views.at(-1), height, spare);
    });
  while (height > 1 && !fits(height)) height--;
  let isoHeight = 1;
  if (set.iso) {
    const target = set.iso.presence ?? WIDE_ISO_PRESENCE;
    for (let next = 2; width(set.iso, next) <= ISO_ROOM && isoPresence(set, height, next) <= target; next++)
      isoHeight = next;
  }
  return { wide: true, height, isoHeight };
}

/** What a 390 px phone shows a bag page's drawings at (gallery.css): 92% of the 346 px panel over the 328 px they need. */
const PHONE_ZOOM = 0.97;

/**
 * The layout of each of a bag's panels (`drawingPanels`). Versions' sets each have their own, as one bag's page does. The
 * two sizes of an expanding bag share one scale, so that the growth shows: the taller at `BAG_DRAWING_HEIGHT`, or taller
 * where the smaller would otherwise be under its type's least height (`drawingMinHeight`) on a 390 px phone, and both
 * lower where a row has no room. Throws when no scale does both.
 */
export function panelLayouts(model: PublicModel, panels: readonly DrawingPanelSet[]): readonly BagLayout[] {
  const heights = panels.map(({ builds }) => builds[0]?.dimensionsMm?.height ?? 0);
  if (!panels.some(({ key }) => key === setKey(model.slug, { expanded: true })))
    return panels.map(({ set }, i) => bagLayout(set, !!heights[i]));
  const [small, tall] = [Math.min(...heights), Math.max(...heights)];
  const least = Math.ceil(drawingMinHeight(model.category) / PHONE_ZOOM);
  for (let px = Math.max(BAG_DRAWING_HEIGHT, Math.ceil((least * tall) / small)); ; px--) {
    const drawn = heights.map((mm) => Math.round((mm * px) / tall));
    if (Math.min(...drawn) < least)
      throw new Error(`${model.slug}: its two sizes do not fit one scale with the smaller at least ${least} px tall`);
    const layouts = panels.map(({ set }, i) => bagLayout(set, true, drawn[i]));
    if (layouts.every(({ height }, i) => height === drawn[i])) return layouts;
  }
}

/** A drawing without measurements still fits its column. */
export function unscaledDrawingHeight(set: DrawingSet | undefined): number {
  const views = drawingViews(framedSet(set));
  const ratio = widestPair(views, 1000) / 1000;
  let height = ratio > 0 ? Math.min(180, Math.floor(DRAWING_PAIR_WIDTH / ratio)) : 180;
  while (height > 1 && widestPair(views, height) > DRAWING_PAIR_WIDTH) height--;
  return height;
}

/**
 * One px/mm factor per band, fitted to `models`. `filtered` are the same bags as the filtered listings list them: a page
 * draws each bag's first remaining version at its band's factor, so its pairs are checked there too.
 *
 * A `LISTING_FIT` row never moves a band's factor or its phone zoom floor: the bags without rows set both, and a row's
 * bag has to fit them. A row applies only to a bag measured at one height in every version, so every listing draws it
 * alike.
 *
 * A `LISTING_ISO` row moves neither: its bag sets both as if it had no row.
 */
export function drawingScales(
  models: readonly PublicModel[],
  drawings: Readonly<Record<string, DrawingSet>>,
  bands: Bands = DRAWING_BANDS,
  overrides: Overrides = DRAWING_OVERRIDES,
  filtered: readonly PublicModel[] = [],
  scale: import("./routes.ts").TypeGroup["drawingScale"] = "bands",
): DrawingScales {
  const sets = Object.fromEntries(Object.entries(drawings).map(([key, drawn]) => [key, framedSet(drawn)]));
  const listed = [...models, ...filtered].filter((model) => sets[openingKey(model)]);
  for (const model of listed) {
    const heights = new Set(model.builds.map((build) => build.dimensionsMm?.height ?? 0));
    if (listingFit(model) && (heights.size !== 1 || heights.has(0)))
      throw new Error(
        `The LISTING_FIT row for ${DRAWINGS[openingKey(model)]} can't apply to ${model.slug}: a row needs every version of ` +
          "its bag measured and drawn at one height",
      );
  }
  const groups = new Map<string, { model: PublicModel; set: DrawingSet; fit: ListingFit | undefined }[]>();
  for (const model of models) {
    const set = sets[openingKey(model)];
    if (!set) continue;
    if (scale === "common" && overrides[model.slug] !== undefined)
      throw new Error(`Drawing override for ${model.slug} conflicts with a common scale`);
    const key = scale === "common" ? "common" : drawingBand(model, bands, overrides);
    groups.set(key, [...(groups.get(key) ?? []), { model, set, fit: listingFit(model) }]);
  }
  const result: Record<string, { pxPerMm: number; minimumZoom: number }> = {};
  for (const [key, entries] of groups) {
    type Entry = (typeof entries)[number];
    const width = ({ model, set, fit }: Entry, factor: number) =>
      pairWidth(model, fit ? listingSet(model, set) : set, fittedPxPerMm(factor, model));
    const fits = (factor: number, among: readonly Entry[]) =>
      among.every((entry) => width(entry, factor) <= DRAWING_PAIR_WIDTH);
    const largest = (among: readonly Entry[]) => {
      const measured = among.map((entry) => firstHeight(entry.model)).filter((mm) => mm > 0);
      let low = 0;
      let high = measured.length ? 1000 / Math.min(...measured) : 0;
      for (let i = 0; i < 40; i++) {
        const middle = (low + high) / 2;
        if (fits(middle, among)) low = middle;
        else high = middle;
      }
      return low;
    };
    const chosen = overrides[entries[0]?.model.slug ?? ""];
    const fitted = entries.filter((entry) => entry.fit);
    const plain = entries.filter((entry) => !entry.fit);
    const codes = fitted.map((entry) => DRAWINGS[openingKey(entry.model)]).join(", ");
    // A row keeps the scale and zoom floor the measured bags without rows set, so it needs a band that has them.
    if (fitted.length && typeof chosen === "number")
      throw new Error(
        `The LISTING_FIT row for ${codes} can't apply in ${key}: its band has a numeric override, with no other bag ` +
          "whose scale it keeps; remove the row or the override",
      );
    if (fitted.length && !plain.some((entry) => firstHeight(entry.model) > 0))
      throw new Error(
        `The LISTING_FIT row for ${codes} needs a measured bag without a row in ${key}, whose scale it keeps; ` +
          "remove the row",
      );
    let factor: number;
    if (typeof chosen === "number") {
      if (!Number.isFinite(chosen) || chosen <= 0 || !fits(chosen, entries))
        throw new Error(`Drawing override does not fit ${key}`);
      factor = chosen;
    } else {
      // The bags without rows set the scale alone; a row's bag only has to fit it.
      factor = largest(plain);
      const wide = fitted.filter((entry) => width(entry, factor) > DRAWING_PAIR_WIDTH);
      if (wide.length)
        throw new Error(
          `The LISTING_FIT rows lower ${key}'s scale: at the scale the other bags set, the drawings of ` +
            wide.map((entry) => `${entry.model.slug} (${width(entry, factor)} px)`).join(", ") +
            ` are wider than the ${DRAWING_PAIR_WIDTH} px column; make their rows smaller`,
        );
    }
    for (const entry of fitted) {
      const mm = firstHeight(entry.model);
      if (widestPair(drawingViews(entry.set), listingDrawHeight(entry.set, mm, factor)) <= DRAWING_PAIR_WIDTH)
        throw new Error(
          `The LISTING_FIT row for ${DRAWINGS[openingKey(entry.model)]} changes nothing: ${entry.model.slug} fits ${key}'s ` +
            "scale without it; remove the row",
        );
    }
    const listed = (entry: Entry) => listingSet(entry.model, entry.set);
    // The zoom that brings the view nearest its own minimum down to it; above 1, a view is already below.
    const zoom = (among: readonly Entry[], drawn = listed) => {
      const zooms = among.flatMap((entry) => {
        const set = drawn(entry);
        const mm = firstHeight(entry.model);
        const pxPerMm = fittedPxPerMm(factor, entry.model);
        // A card falls back to the unscaled size for a measured bag a factor draws at 0 px: below any floor.
        if (mm > 0 && Math.round(mm * pxPerMm) === 0) return [Number.POSITIVE_INFINITY];
        const height = listingDrawHeight(set, mm, pxPerMm);
        const floor = drawingMinHeight(entry.model.category);
        return drawingViews(set).map(([view, drawing]) => floor / listingViewBox(set, view, drawing, height).height);
      });
      return Math.ceil(Math.max(...zooms) * 1e6) / 1e6;
    };
    const minimumZoom = zoom(entries);
    const ownIso = entries.filter((entry) => isoRow(entry.model) !== undefined);
    for (const entry of ownIso) {
      const height = listingDrawHeight(entry.set, firstHeight(entry.model), fittedPxPerMm(factor, entry.model));
      const [before, after] = [entry.set, listed(entry)].map(
        (set) => set.iso && listingViewBox(set, "iso", set.iso, height).height,
      );
      if (before === after)
        throw new Error(
          `The LISTING_ISO row for ${DRAWINGS[openingKey(entry.model)]} changes nothing: ${entry.model.slug}'s ¾ is ` +
            "as tall without it; remove the row",
        );
    }
    const unrowed = ownIso.length
      ? zoom(entries, (entry) => (ownIso.includes(entry) ? entry.set : listed(entry)))
      : minimumZoom;
    if (minimumZoom !== unrowed)
      throw new Error(
        `The LISTING_ISO rows change ${key}'s minimum zoom from ${unrowed} to ${minimumZoom}: the ¾ of ` +
          `${ownIso.map((entry) => entry.model.slug).join(", ")} would resize every card on a phone; change their rows`,
      );
    if (minimumZoom > 1) throw new Error(`Drawing scale cannot fit ${key} above its minimum height`);
    // The phone strip zooms every card in the band to its smallest view, so a row's views may not set that floor.
    const others = fitted.length ? zoom(plain) : minimumZoom;
    if (minimumZoom !== others)
      throw new Error(
        `The LISTING_FIT rows raise ${key}'s minimum zoom from ${others} to ${minimumZoom}: the views of ${codes} ` +
          "are smaller than every other bag's; make their rows larger",
      );
    // A common scale also shares the phone zoom floor. Keep the band keys the cards and rulers use.
    const fittedScale = { pxPerMm: factor, minimumZoom };
    for (const { model } of entries) result[drawingBand(model, bands, overrides)] = fittedScale;
  }
  for (const model of listed) {
    const band = drawingBand(model, bands, overrides);
    const factor = result[band]?.pxPerMm;
    if (factor === undefined) continue;
    const width = listingPairWidth(model, sets[openingKey(model)], fittedPxPerMm(factor, model));
    const mm = firstHeight(model);
    if (width > DRAWING_PAIR_WIDTH)
      throw new Error(
        `The drawings of ${model.slug} are ${width} px wide where a listing draws its ` +
          `${mm > 0 ? `${mm} mm` : "unmeasured"} version at ${band}'s scale, wider than the ${DRAWING_PAIR_WIDTH} px ` +
          "column; change its drawings or its band",
      );
  }
  return result;
}

/** The widest pair a listing card draws for a bag's first version at `pxPerMm`, in the card's whole pixels. */
export function listingPairWidth(model: PublicModel, set: DrawingSet | undefined, pxPerMm: number): number {
  return pairWidth(model, framedSet(listingSet(model, set)), pxPerMm);
}

const pairWidth = (model: PublicModel, set: DrawingSet | undefined, pxPerMm: number): number =>
  widestPair(drawingViews(set), listingDrawHeight(set, firstHeight(model), pxPerMm), stackedViews(model));

/** A listing fit's share of the band's factor, as one expression for the cards and the checks. */
const fittedPxPerMm = (factor: number, model: PublicModel): number => factor * (listingFit(model)?.views ?? 1);

const firstHeight = (model: PublicModel): number => modelSummary(model).versions[0]?.dimensionsMm?.height ?? 0;

const listingFit = (model: PublicModel): ListingFit | undefined => LISTING_FIT[DRAWINGS[openingKey(model)] ?? ""];

const isoRow = (model: PublicModel): number | undefined => LISTING_ISO[DRAWINGS[openingKey(model)] ?? ""];

/** The px/mm a listing card draws a bag's views and their dimension lines at: its band's, times its listing fit's share. */
export function bagPxPerMm(scales: DrawingScales, model: PublicModel): number {
  return fittedPxPerMm(scales[drawingBand(model)]?.pxPerMm ?? 0, model);
}

/** The drawings a listing card draws: its ¾ at its `LISTING_FIT` or `LISTING_ISO` row's share of the views' height. */
export function listingSet(model: PublicModel, set: DrawingSet): DrawingSet;
export function listingSet(model: PublicModel, set: DrawingSet | undefined): DrawingSet | undefined;
export function listingSet(model: PublicModel, set: DrawingSet | undefined): DrawingSet | undefined {
  const isoHeight = listingFit(model)?.iso ?? isoRow(model);
  return isoHeight !== undefined && set?.iso ? { ...set, iso: { ...set.iso, isoHeight } } : set;
}

/** A shared zoom floor keeps every bag in a band at one factor, instead of clamping individual views. */
export function drawingScaleCss(scales: DrawingScales): string {
  return (
    `.listing-draw{--pair:${DRAWING_PAIR_WIDTH}px;--ig:${DRAWING_ISO_GAP}px}` +
    Object.entries(scales)
      .sort(([a], [b]) => a.localeCompare(b))
      .flatMap(([key, scale]) => (scale ? [`.listing-draw[data-scale="${key}"]{--mz:${scale.minimumZoom}}`] : []))
      .join("")
  );
}
