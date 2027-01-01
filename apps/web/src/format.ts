import type { Fabric, PublicBuild } from "@cj/schema";

/** U+202F, the narrow no-break space: between a number and its unit, and between thousands, so neither can wrap. */
export const NNBSP = "\u202f";

/** A whole number's digits with its thousands separated: 1343 is "1 343". */
export function groupThousands(value: number): string {
  return String(value).replace(/\B(?=(\d{3})+$)/g, NNBSP);
}

/** The words that mark a volume as our own estimate: before the figure, and as the bag page's source line. */
export const ESTIMATE = { before: "about ", source: "our estimate" };

/** A shown volume, marked when it is our estimate. */
export const markEstimate = (volume: string, estimated: boolean | undefined) =>
  estimated ? `${ESTIMATE.before}${volume}` : volume;

/** A capacity in litres, as published. */
export function formatCapacity(litres: number): string {
  return `${litres}${NNBSP}L`;
}

/**
 * Two formatted measurements as one range. A shared unit is written once, joined by a closed en dash ("520–1 480 g")
 * or the given word; ends in different units ("12.0 oz – 1.15 lb") keep both, spaced. Ends that read the same (two
 * weights a few grams apart can print the same pounds) are one figure, never "1.76–1.76 lb".
 */
export function formatRange(low: string, high: string, join = "\u2013"): string {
  if (low === high) return low;
  // The unit starts at the first narrow no-break space that no digit follows (one between thousands has a digit).
  const unit = (text: string) => text.slice(text.search(/\u202f\D/));
  if (unit(low) === unit(high)) return `${low.slice(0, -unit(low).length)}${join}${high}`;
  return `${low}${join === "\u2013" ? " \u2013 " : join}${high}`;
}

const FABRIC_NAMES: Readonly<Record<Fabric, string>> = {
  uhmwpe: "UHMWPE",
  ecopak: "ECOPAK",
  "x-pac": "X-Pac",
  nylon: "Nylon",
  polyester: "Polyester",
  canvas: "Canvas",
};

/** A listed fabric's display name. */
export function formatFabric(fabric: Fabric): string {
  return FABRIC_NAMES[fabric];
}

/** Every fabric a build is listed under, in the data's order; one for nearly every build. */
export const buildFabrics = (build: Pick<PublicBuild, "fabric" | "alsoFabrics">): Fabric[] => [
  build.fabric,
  ...(build.alsoFabrics ?? []),
];

/** Those fabrics by name: "Polyester / Nylon". */
export const fabricNames = (build: Pick<PublicBuild, "fabric" | "alsoFabrics">): string =>
  buildFabrics(build).map(formatFabric).join(" / ");

type Shell = Pick<PublicBuild, "fabric" | "alsoFabrics" | "shellFabrics">;

/** Whole grams, as v29 shows every weight: "520 g", "1 150 g". */
export function formatGrams(grams: number): string {
  return `${groupThousands(grams)}${NNBSP}g`;
}

/** A maximum load converted from the maker's pounds: kilograms to one decimal, "45.4 kg" (docs/units.md). */
export function formatLoad(grams: number): string {
  return `${(grams / 1000).toFixed(1)}${NNBSP}kg`;
}

/**
 * A build's exact fabrics and grades, from its listed shell fabrics in order, each style once ("ULTRA 400X"). One style
 * sold in two fabrics is followed by both.
 */
export function fabricGrades(build: Shell): string[] {
  const styles = [...new Set(build.shellFabrics.map((fabric) => fabric.style))];
  return build.alsoFabrics && styles.length === 1 ? [`${styles[0]} (${fabricNames(build)})`] : styles;
}

/**
 * The fabrics a reader sees named: the shell grades, then any second listed fabric, each style once. Only the shell
 * grades set the fabric class, filters and sort keys, so those keep reading `fabricGrades`.
 */
export function shownFabrics(build: Shell & Pick<PublicBuild, "secondaryFabrics">): string[] {
  return [...new Set([...fabricGrades(build), ...(build.secondaryFabrics ?? []).map((fabric) => fabric.style)])];
}

/**
 * The base panel's fabric style, shown after `shownFabrics` with a "base" label on the bag page only; undefined when
 * none is listed or it is already named there. Like the second fabric, it never sets the class, filters or sort keys.
 */
export function shownBase(build: Shell & Pick<PublicBuild, "secondaryFabrics" | "baseFabric">): string | undefined {
  const style = build.baseFabric?.style;
  return style && !shownFabrics(build).includes(style) ? style : undefined;
}

/** The grades as one string ("ULTRA 400X", or "ULTRA 400X · ULTRA 200X" for a shell in two); empty when none is listed. */
export function fabricGrade(build: Shell): string {
  return fabricGrades(build).join(" · ");
}
