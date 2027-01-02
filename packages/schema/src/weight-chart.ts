import { z } from "zod";

const index = z.int().nonnegative();
// Litres, grams, fabric, imperial weight. A list of one fabric adds the version's name, empty for a bag's only version;
// elsewhere a version in two fabrics is a point in each, both named for the two.
const point = z.tuple([
  z.number().positive(),
  z.int().positive(),
  index.max(5),
  z.string().min(1),
  z.string().optional(),
]);
const model = z.tuple(
  [
    z.string().regex(/^[a-z0-9-]+$/),
    z.string().min(1),
    z.string().min(1),
    index.max(2),
    z.array(point).min(1),
    // The volume in words, for a bag whose volume is our estimate or that has other volumes.
    z.string().min(1).optional(),
    // For a bag that expands or compresses: the weight its level bar sits at, then its other volumes.
    z.int().positive().optional(),
  ],
  z.number().positive(),
);
// Positions are integer tenths of an SVG unit, from the bag's first mark. The optional segment runs from the bag to the
// name.
const label = z.tuple([
  index,
  z.int(),
  z.int(),
  z.enum(["left", "right", "center"]),
  z.boolean(),
  z.tuple([z.int(), z.int(), z.int(), z.int()]).nullable(),
]);
const colour = z.string().regex(/^#[0-9a-f]{6}$/);
const inks = z
  .array(z.union([colour, z.literal("currentColor")]))
  .min(1)
  .max(16);
const guides = z.strictObject({
  rates: z.array(z.int().positive()).min(1).max(16),
  day: inks,
  night: inks,
});
const scale = z.strictObject({
  from: index,
  skip: index,
  x0: index,
  dx: z.int().positive(),
  low: index,
  dy: z.int().positive(),
  fabrics: z.array(z.enum(["Nylon", "X-Pac", "UHMWPE", "ECOPAK", "Canvas", "Polyester"])).length(6),
  light: z.array(colour).length(6),
  night: z.array(colour).length(6),
  steps: z.array(z.number().min(0.02)).length(11),
  grams: z.int().min(100),
  pounds: z.number().min(0.25),
  metric: guides,
  imperial: guides,
});
/**
 * The scale the next version of the charts writes: both ends of the omitted stretch, in whole or half litres. The gate
 * takes it before any page does, as a preview is checked by the gate already on `main`. That version makes it the only one.
 */
export const nextChartScaleSchema = scale.extend({
  /** The two ends of the omitted stretch, and how much of the axis it takes out: 0 where nothing is omitted. */
  from: z.number().nonnegative().multipleOf(0.5),
  to: z.number().positive().multipleOf(0.5),
  skip: z.number().nonnegative(),
  /** The volumes nearest the strip on each side. */
  beside: z.array(z.number().positive()).max(2),
  dx: z.number().positive(),
});
export const weightChartSchema = z.strictObject({
  scale,
  models: z.array(model).min(1),
  phone: z.array(label),
  wide: z.array(label),
});
const nextChartSchema = weightChartSchema.extend({ scale: nextChartScaleSchema });
type Chart = z.infer<typeof weightChartSchema> | z.infer<typeof nextChartSchema>;
// Cross-record checks run at the seal after structural validation. These hold for both scales.
const checked = <T extends z.ZodType<Chart>>(chart: T) =>
  chart
    .refine(
      ({ scale }) =>
        [scale.metric, scale.imperial].every(
          ({ rates, day, night }) => rates.length === day.length && rates.length === night.length,
        ),
      "Each guide needs both colours",
    )
    .refine(({ scale }) => scale.steps.every((v, i) => v > (scale.steps[i - 1] ?? 0)), "Scale steps must increase")
    .refine(
      ({ models }) =>
        models.every(([, , , , points, , level, ...volumes]) =>
          level === undefined ? !volumes.length : volumes.length > 0 && points.some(([, g]) => g === level),
        ),
      "A level bar needs the weight of one of its bag's versions and another volume",
    )
    .refine(
      ({ models, phone, wide }) =>
        [phone, wide].every((labels) => {
          const ids = new Set(labels.map((l) => l[0]));
          return ids.size === labels.length && labels.every((l) => l[0] < models.length);
        }),
      "Each label must identify a different model in this chart",
    );
const ON_CHART = "Each mark must be on the chart and outside the omitted interval";
/** One scale or the other, each by all of its own rules: both are strict, so a mix of their fields fits neither. */
export const checkedChart = z.union([
  checked(weightChartSchema).refine(({ models, scale }) => {
    const { from, skip, low, dy, x0, dx } = scale;
    if (skip ? from <= x0 || from + 2 >= x0 + dx : from !== 0) return false;
    const shown = (l: number) => !skip || l <= from || l >= from + skip + 2;
    // A level bar may run past either end of the axis, so its volumes need only be outside the interval.
    return models.every(
      ([, , , , points, , , ...volumes]) =>
        volumes.every(shown) &&
        points.every(([l, g]) => g >= low && g <= low + dy && l >= x0 && l <= x0 + dx + skip && shown(l)),
    );
  }, ON_CHART),
  checked(nextChartSchema).refine(({ models, scale }) => {
    const { from, to, skip, beside, low, dy, x0, dx } = scale;
    // Sums of hundredths are not exact.
    const end = x0 + dx + skip + 1e-6;
    if (skip ? from <= x0 || to - from <= skip || to >= end : from !== 0) return false;
    if (beside.length !== (skip ? 2 : 0)) return false;
    const shown = (l: number) => l <= end && (!skip || l <= from || l >= to);
    // A level bar may start before the axis does, but never runs past its end.
    return models.every(
      ([, , , , points, , , ...volumes]) =>
        volumes.every(shown) && points.every(([l, g]) => g >= low && g <= low + dy && l >= x0 && shown(l)),
    );
  }, ON_CHART),
]);
export type WeightChart = z.infer<typeof weightChartSchema>;
