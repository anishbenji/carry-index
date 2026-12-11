import type { PublicModel } from "@cj/schema";

/** Validated per-mille trims become hashed stylesheet rules, never CSP-blocked style attributes. */
export function photoRules(models: readonly PublicModel[]): string {
  const rules = new Set<string>();
  for (const model of models) {
    for (const {
      trim: { left, right },
    } of model.photos ?? []) {
      const width = (1000 - left - right) / 1000;
      const position = left + right === 0 ? 50 : (left / (left + right)) * 100;
      rules.add(`.pt-${left}-${right}{--pw:${width};--px:${position.toFixed(4)}%}`);
    }
  }
  return [...rules].join("");
}

/** Phone crops still paint the square source at the full tile height. */
export function photoSizes(): string {
  return "(min-width: 900px) 187px, min(calc((100vw - 2.5rem - 4px) * 0.78), 22rem)";
}
