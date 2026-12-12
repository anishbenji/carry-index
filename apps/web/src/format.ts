import type { Fabric, PublicBuild } from "@cj/schema";

/** U+202F, the narrow no-break space: between a number and its unit, and between thousands, so neither can wrap. */
export const NNBSP = "\u202f";

/** A whole number's digits with its thousands separated: 1343 is "1 343". */
export function groupThousands(value: number): string {
  return String(value).replace(/\B(?=(\d{3})+$)/g, NNBSP);
}

/** A capacity in litres, as published. */
export function formatCapacity(litres: number): string {
  return `${litres}${NNBSP}L`;
}

const FABRIC_NAMES: Readonly<Record<Fabric, string>> = {
  uhmwpe: "UHMWPE",
  ecopak: "EcoPak",
  "x-pac": "X-Pac",
  nylon: "Nylon",
  polyester: "Polyester",
};

/** A listed fabric's display name. */
export function formatFabric(fabric: Fabric): string {
  return FABRIC_NAMES[fabric];
}

/** Whole grams, as v29 shows every weight: "520 g", "1 150 g". */
export function formatGrams(grams: number): string {
  return `${groupThousands(grams)}${NNBSP}g`;
}

/** A build's exact fabrics and grades, from its listed shell fabrics in order, each style once ("ULTRA 400X"). */
export function fabricGrades(build: Pick<PublicBuild, "shellFabrics">): string[] {
  return [...new Set(build.shellFabrics.map((fabric) => fabric.style))];
}

/** The grades as one string ("ULTRA 400X", or "ULTRA 400X · ULTRA 200X" for a shell in two); empty when none is listed. */
export function fabricGrade(build: Pick<PublicBuild, "shellFabrics">): string {
  return fabricGrades(build).join(" · ");
}
