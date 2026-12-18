import type { PublicBuild } from "@cj/schema";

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
    return [pockets.count, POCKET[pockets.kind], pockets.form && FORM[pockets.form]].filter(Boolean).join(" · ");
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

/** How the build opens; `ours` when that is our own assessment, which the page then says. */
export function openingFact(build: PublicBuild): { text: string | null; sources: CardCredit[]; ours?: true } {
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
  const sameCredit =
    build.openingSource.url === incoming.source.url && build.openingSource.archived === incoming.source.archived;
  return { text, sources: sameCredit ? [build.openingSource] : [build.openingSource, incoming.source] };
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
