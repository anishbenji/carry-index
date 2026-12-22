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
const model = z.tuple([
  z.string().regex(/^[a-z0-9-]+$/),
  z.string().min(1),
  z.string().min(1),
  index.max(2),
  z.array(point).min(1),
]);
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
export const weightChartSchema = z.strictObject({
  models: z.array(model).min(1),
  phone: z.array(label),
  wide: z.array(label),
});
// Cross-record checks run at the seal after structural validation.
export const checkedChart = weightChartSchema.refine(
  ({ models, phone, wide }) =>
    [phone, wide].every((labels) => {
      const ids = new Set(labels.map((l) => l[0]));
      return ids.size === labels.length && labels.every((l) => l[0] < models.length);
    }),
  "Each label must identify a different model in this chart",
);
export type WeightChart = z.infer<typeof weightChartSchema>;
