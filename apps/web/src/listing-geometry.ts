import type { PublicModel } from "@cj/schema";
import { hangRoom, listingViewBox, pairLead, stackedViews, viewSize } from "./drawing-scale.ts";
import { openingKey } from "./drawing-sets.ts";
import type { DrawingSet, View } from "./drawings.ts";
import { BODY_BOXES, baseDrop, bodyFoot, DRAWINGS } from "./drawings.ts";

/** What listing.css needs to know of one bag's drawings, under the names of its custom properties. */
export interface ListingGeometry {
  /** The side view's painted height, px. */
  ht: number;
  /** Where the height line stands, in percent of the image's height. */
  foot: number;
  /** How far the pairs stand right of the middle, rem. */
  lead: number;
  /** The front and back views' base alignment, in percent of their own height, where they need one. */
  fs?: number;
  bs?: number;
  /** The room below the back and the front for what hangs there, px. */
  hang: number;
  fh: number;
  /** The back's own height-line foot, only where the front's would set it half a pixel off. */
  backFoot?: number;
  /** A fitted ¾'s own height on the phone strip (`LISTING_FIT`, `LISTING_ISO`), px. */
  isoHeight?: number;
  /** Without a side, the front shares the back's row and needs the same strap clearance. */
  frontHangs: boolean;
}

/** `set` is the card's own (`listingSet`), drawn at `height` (`listingDrawHeight`). */
export function listingGeometry(model: PublicModel, set: DrawingSet, height: number): ListingGeometry {
  const key = openingKey(model);
  const boxes = BODY_BOXES[DRAWINGS[key] ?? ""];
  const paintedHeight = (view: DrawingSet["front"]) => viewSize(view, height).height;
  const reference = set.side ? "side" : "front";
  const referenceBox = boxes?.[reference];
  const ht = paintedHeight(set.side ?? set.front);
  const dropOf = (key: View): number => {
    const view = set[key];
    const box = boxes?.[key];
    if (!view) return 0;
    return box && referenceBox
      ? baseDrop(boxes, key, box[2], referenceBox[2], paintedHeight(view) / ht, reference)
      : (view.drop ?? 0);
  };
  const front = dropOf("front");
  const back = dropOf("back");
  // A back view lowered onto the side's base line hangs below its box; its width line clears the overhang.
  const hang = set.back ? Math.max(0, Math.round(back * paintedHeight(set.back))) : 0;
  const foot = bodyFoot(key, set);
  const backFoot = set.back ? bodyFoot(key, set, "back") : foot;
  return {
    ht,
    foot,
    lead: pairLead(set, height, stackedViews(model)),
    ...(front && { fs: Math.round(front * 1e4) / 1e2 }),
    ...(back && { bs: Math.round(back * 1e4) / 1e2 }),
    hang,
    // The front's row has only the gap above its width line, so it gets room only where a strap passes that gap.
    fh: hangRoom([{ ...set.front, drop: front }], height, 0),
    ...(set.back && (Math.abs(backFoot - foot) / 100) * paintedHeight(set.back) >= 0.5 && { backFoot }),
    // On the phone strip a fitted ¾ keeps the row's height, standing on the views' base line, not on their width lines.
    ...(set.iso?.isoHeight !== undefined && { isoHeight: listingViewBox(set, "iso", set.iso, height).height }),
    frontHangs: !set.side && !stackedViews(model) && hang > 0,
  };
}

/**
 * A list's sheet has a rule for each drawn bag, so on a long list the rules outgrow the cards. Above this many listed
 * bags each card carries its figures in `data-geo` instead, read by one set of rules that stops growing. On a shorter
 * list the rules are the smaller of the two (measured 22 Dec 2026: the two cost the same at about 35 bags).
 */
const MOST_BAG_RULES = 35;
export const cardsHoldGeometry = (bags: number): boolean => bags > MOST_BAG_RULES;

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
/** Each figure's unit, how many units make 1 of it, and its letters: each stands for twice the units of the last. */
const FIELDS = {
  ht: ["1px", 1, 9],
  foot: [".1%", 10, 8],
  fs: [".01%", 100, 11],
  bs: [".01%", 100, 12],
  hang: ["1px", 1, 6],
  fh: ["1px", 1, 6],
} as const;
type Field = keyof typeof FIELDS;
const NAMES = Object.keys(FIELDS) as Field[];
const lettersOf = (field: Field): string[] => {
  const from = NAMES.slice(0, NAMES.indexOf(field)).reduce((sum, name) => sum + FIELDS[name][2], 0);
  return [...LETTERS.slice(from, from + FIELDS[field][2])];
};
/** The marks for a shift up, not down. */
const UP = { fs: "0", bs: "1" } as const;
/** `lead` is one mark for each tenth of a rem from .1 to .6, the most `pairLead` gives. */
const LEADS = "234567";

function code(field: Field, value: number): string {
  const units = Math.round(Math.abs(value) * FIELDS[field][1]);
  const letters = lettersOf(field);
  if (!Number.isFinite(value) || units >= 2 ** letters.length || (value < 0 && !(field in UP)))
    throw new Error(`a listing drawing's ${field} of ${value} is outside its letters in data-geo`);
  return letters.filter((_, bit) => (units >> bit) & 1).join("") + (value < 0 ? UP[field as keyof typeof UP] : "");
}

/** The `data-geo` of a card's drawings, and of each view whose figures differ from its card's. */
export function geometryCodes(geometry: ListingGeometry): {
  card: string;
  front?: string;
  back?: string;
  iso?: string;
} {
  const { lead, backFoot, isoHeight, frontHangs } = geometry;
  const mark = lead ? LEADS[Math.round(lead * 10) - 1] : "";
  if (mark === undefined) throw new Error(`a listing drawing's lead of ${lead}rem has no mark in data-geo`);
  return {
    card: NAMES.map((name) => code(name, geometry[name] ?? 0)).join("") + mark,
    ...(frontHangs && { front: "" }),
    ...(backFoot !== undefined && { back: code("foot", backFoot) }),
    ...(isoHeight !== undefined && { iso: code("ht", isoHeight) }),
  };
}

/**
 * The rules that read `data-geo`: at most one for each letter and mark, however many bags the list has. A letter's own
 * property starts `--_`, as the sheets already use `--r`, `--z` and other single letters.
 */
export function geometryCodeCss(geometries: readonly ListingGeometry[]): string {
  const codes = geometries.map(geometryCodes);
  const used = new Set(codes.flatMap(({ card, back = "", iso = "" }) => [...card, ...back, ...iso]));
  const lettersUsed = (field: Field) => lettersOf(field).filter((letter) => used.has(letter));
  const sum = (field: Field) => {
    const letters = lettersOf(field);
    const terms = lettersUsed(field).map((letter) => `var(--_${letter},0)*${2 ** letters.indexOf(letter)}`);
    const up = field in UP && used.has(UP[field as keyof typeof UP]) ? `*var(--${field}u,1)` : "";
    return terms.length ? `--${field}:calc((${terms.join(" + ")})*${FIELDS[field][0]}${up})` : "";
  };
  // A view's own figure starts from nothing, not from the letters it inherits from its card.
  const restart = (view: string, field: Field) =>
    `:where(.view-${view})[data-geo]{${lettersUsed(field)
      .map((letter) => `--_${letter}:0`)
      .join(";")}}`;
  const own = (view: "front" | "back" | "iso") => codes.some((each) => each[view] !== undefined);
  const rule = (mark: string, declaration: string) => (used.has(mark) ? `[data-geo*="${mark}"]{${declaration}}` : "");
  return (
    (own("back") ? restart("back", "foot") : "") +
    (own("iso") ? restart("iso", "ht") : "") +
    [...LETTERS].map((letter) => (used.has(letter) ? `[data-geo*=${letter}]{--_${letter}:1}` : "")).join("") +
    rule(UP.fs, "--fsu:-1") +
    rule(UP.bs, "--bsu:-1") +
    [...LEADS].map((mark, i) => rule(mark, `--lead:.${i + 1}rem`)).join("") +
    `[data-geo]{${NAMES.map(sum).filter(Boolean).join(";")}}` +
    (own("front") ? ".view-front[data-geo] .im{margin-bottom:var(--drop)}" : "") +
    (own("iso")
      ? "@media screen and (max-width:899px){.view-iso[data-geo] .im>:is(img,.drawing-space){height:var(--ht)}" +
        ".view-iso[data-geo] .im{margin-bottom:calc(var(--r) + var(--drop))}}"
      : "")
  );
}
