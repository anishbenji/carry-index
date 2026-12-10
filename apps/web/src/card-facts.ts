import type { PublicBuild } from "@cj/schema";

export type CardCredit = NonNullable<PublicBuild["weightSource"]>;

export interface ChecklistRow {
  label: string;
  text: string;
  source: CardCredit;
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
    if (!fact?.source) return;
    const text = format(fact.value);
    rows.push({ label, text: fact.words ? `${text} · ${fact.words}` : text, source: fact.source });
  }
  add("Hip belt", card.hipBelt, (value) => BELT[value]);
  add("Load lifters", card.loadLifters, yesNo);
  add("Frame sheet", card.frameSheet, yesNo);
  add("Bottle pockets", card.bottlePockets, (pockets) =>
    pockets.count === 0
      ? "None"
      : [pockets.count, POCKET[pockets.kind], pockets.form && FORM[pockets.form]].filter(Boolean).join(" · "),
  );
  add("Hidden pocket", card.hiddenPocket, yesNo);
  add("Luggage pass-through", card.luggagePassThrough, yesNo);
  return rows;
}
