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

/** Match the cropped phone tile and the desktop two-column grid. */
export function photoSizes(trim: { left: number; right: number }): string {
  const width = (1000 - trim.left - trim.right) / 1000;
  return `(min-width: 900px) 187px, min(calc((100vw - 2.625rem) * ${(0.78 * width).toFixed(4)}), ${(22 * width).toFixed(3)}rem)`;
}
