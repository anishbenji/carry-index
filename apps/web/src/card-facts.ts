import type { LaptopFigure, PublicBuild } from "@cj/schema";
import { formatLaptop } from "./listing-view.ts";

export type CardCredit = NonNullable<PublicBuild["weightSource"]>;

export interface ChecklistRow {
  label: string;
  text: string;
  absent: boolean;
  /** Null when the value is our own assessment, which the row then says. */
  source: CardCredit | null;
}

const BELT = { none: "No", included: "Included", attachment_points: "Attachment points" } as const;
const POCKET = {
  stretch: "stretch",
  internal: "internal",
  internal_stretch: "internal stretch",
  external: "external",
  external_access: "external access",
  none: "",
} as const;
const FORM = { zip_expandable: "zip-expandable", fold_away: "fold-away" } as const;
const yesNo = (value: boolean): string => (value ? "Yes" : "No");

export function checklistRows(build: PublicBuild): ChecklistRow[] {
  const card = build.card;
  if (!card) return [];
  const rows: ChecklistRow[] = [];
  function add<T>(
    label: string,
    fact: { value: T; source: CardCredit | null; words?: string | null } | null,
    format: (value: T) => string,
  ) {
    if (!fact) return;
    const text = format(fact.value);
    rows.push({
      label,
      absent: fact.value === "none",
      text: fact.words ? `${text} · ${fact.words}` : text,
      source: fact.source,
    });
  }
  add("Hip belt", card.hipBelt, (value) => BELT[value]);
  add("Load lifters", card.loadLifters, yesNo);
  add("Frame sheet", card.frameSheet, yesNo);
  add("Bottle pockets", card.bottlePockets, (pockets) => {
    if (pockets.count === 0) return "None";
    if (pockets.kind === "external_and_internal") return "1 external, 1 internal";
    // "stretch mesh" after it already says "stretch".
    const kind = /^stretch\b/i.test(card.bottlePockets?.words ?? "")
      ? POCKET[pockets.kind].replace(/ ?stretch$/, "")
      : POCKET[pockets.kind];
    return [pockets.count, kind, pockets.form && FORM[pockets.form]].filter(Boolean).join(" · ");
  });
  add("Hidden pocket", card.hiddenPocket, yesNo);
  add("Luggage pass-through", card.luggagePassThrough, yesNo);
  return rows;
}

const LAPTOP_ACCESS = {
  own_compartment: "Own compartment",
  side_zip: "Side zip",
  inside_main: "Inside main compartment",
} as const;

const OPENING_KIND = {
  clamshell_flat: ["Flat clamshell", /clamshell|opens flat|lay.flat/i],
  clamshell: ["Clamshell", /clamshell/i],
  clamshell_partial: ["Partial clamshell", /clamshell/i],
  front_panel: ["Front panel", /front|panel/i],
  top: ["Top-loading", /\btop\b/i],
  roll_top: ["Roll top", /roll/i],
} as const;

/**
 * How the build opens; `ours` when that is our own assessment, which the page then says. `apart` holds each source with
 * its own words when `text` joins the words of two.
 */
export function openingFact(build: PublicBuild): {
  text: string | null;
  sources: CardCredit[];
  ours?: true;
  apart?: CreditedText[];
} {
  const old = build.opening;
  const incoming = build.card?.opens;
  if (!incoming || (old && !incoming.source)) {
    return { text: old, sources: old && build.openingSource ? [build.openingSource] : [] };
  }
  const [kind, named] = OPENING_KIND[incoming.value];
  if (!old || !build.openingSource || !incoming.source) {
    const text = named.test(incoming.words) ? incoming.words : `${kind} · ${incoming.words}`;
    return incoming.source ? { text, sources: [incoming.source] } : { text, sources: [], ours: true };
  }
  const comparable = (text: string) => text.toLowerCase().replace(/(\d+)\s*degrees?\b/g, "$1°");
  const before = comparable(old);
  const after = comparable(incoming.words).replace(/ (?:opening|backpack|panel bags)$/, "");
  let text = old;
  if (!before.includes(after)) {
    text = after.includes(before) ? incoming.words : `${old} · ${incoming.words}`;
  }
  if (sameCredit(build.openingSource, incoming.source)) return { text, sources: [build.openingSource] };
  const sources = [build.openingSource, incoming.source];
  // One maker saying the same words on two pages is named once.
  if (old === incoming.words && build.openingSource.name === incoming.source.name) sources.shift();
  if (text === old || text === incoming.words) return { text, sources };
  const entry = (words: string, source: CardCredit) => ({ text: words, credits: [{ source, what: "opening" }] });
  return {
    text,
    sources,
    apart: [entry(old, build.openingSource), entry(incoming.words, incoming.source)],
  };
}

const sameCredit = (a: CardCredit, b: CardCredit) => a.url === b.url && a.archived === b.archived;

/** One entry of a cell, with what its sources are credited for. */
export interface CreditedText {
  text: string;
  credits: { source: CardCredit | null; what: string }[];
}

const fitText = ({ inches, device }: { inches: number; device: string }) => `${formatLaptop(inches)} ${device}`;

/**
 * The laptop size and the laptop the maker says fits, as one fact when they agree. A laptop named by a source of its own
 * stays apart, so the size's source is never credited with it.
 */
export function laptopFacts(build: PublicBuild): CreditedText[] {
  const { laptopInches: inches, laptopSource } = build;
  const fits = specFacts(build).laptopFits;
  const size = inches
    ? { text: formatLaptop(inches), credits: [{ source: laptopSource, what: "laptop size" }] }
    : undefined;
  if (!fits?.source) return size ? [size] : [];
  const { device } = fits.value;
  const fit = {
    text: fitText(fits.value),
    credits: [{ source: fits.source, what: "laptop fit" }],
  };
  if (!size) return [fit];
  if (!laptopSource || inches !== fits.value.inches) return [size, fit];
  const plain = device === "laptop";
  if (sameCredit(laptopSource, fits.source)) {
    // The earlier date, so neither fact is credited with a later check than its own.
    const source = fits.source.checked < laptopSource.checked ? fits.source : laptopSource;
    return [{ text: plain ? size.text : fit.text, credits: [{ source, what: "laptop size" }] }];
  }
  return plain ? [{ ...size, credits: [...size.credits, ...fit.credits] }] : [size, fit];
}

/**
 * The same facts cut to one entry for the comparison table: the size, else the laptop named as fitting, else that there
 * is a pocket. Null means not known, never "no sleeve".
 */
export function laptopFigure(build: PublicBuild): LaptopFigure | null {
  const { laptopInches: inches, brand } = build;
  if (inches) return { text: formatLaptop(inches), inches };
  const { laptopFits: fits, laptopAccess } = specFacts(build);
  if (fits?.source) {
    const { name } = fits.source;
    const words = fitText(fits.value);
    const label =
      fits.value.device === "and larger laptops"
        ? { text: `${formatLaptop(fits.value.inches)}+`, words }
        : { text: words };
    return { ...label, inches: fits.value.inches, ...(name !== brand && { per: name }) };
  }
  return laptopAccess ? { text: "Yes", words: "Has a laptop pocket", inches: null } : null;
}

export function specFacts(build: PublicBuild) {
  const card = build.card;
  return {
    opening: openingFact(build),
    laptopAccess: card?.laptopAccess?.source
      ? { text: LAPTOP_ACCESS[card.laptopAccess.value], source: card.laptopAccess.source }
      : undefined,
    laptopFits: card?.laptopFits?.source ? card.laptopFits : undefined,
    zips:
      card?.zips
        .filter((zip) => zip.source)
        .map((zip) => ({
          ...zip,
          words: zip.words.replace(/\b(zip)per(s?)\b/gi, "$1$2"),
        })) ?? [],
    maxLoad: card?.maxLoad?.source ? card.maxLoad : undefined,
  };
}
