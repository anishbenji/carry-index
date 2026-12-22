import { z } from "zod";

const index = z.int().nonnegative();
// Litres, grams, fabric, imperial weight. A list of one fabric adds the version's name, empty for a bag's only version.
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
// Positions are integer tenths of an SVG unit. The optional segment runs from the bag to the name.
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

const digits = z.string().regex(/^\d*$/);
const patches = z.record(digits, z.string().min(1));
/** The chart's download (`apps/web/src/weight/pack.ts`): the same bags in columns, each of one length. */
export const packedChartSchema = z
  .strictObject({
    a: z.array(z.string().min(1)).min(1),
    b: z.array(index),
    n: z.array(z.string().min(1)).min(1),
    c: z.string().regex(/^[012]+$/),
    k: z.array(z.int().positive()),
    l: z.array(z.number().positive()),
    g: z.array(z.int().positive()),
    f: z.string().regex(/^[0-5]+$/),
    s: patches,
    h: patches,
    p: patches,
    v: z.array(z.string()).optional(),
    phone: z.array(label),
    wide: z.array(label),
  })
  .refine(({ a, b, n, c, k, l, g, f, v = f, phone, wide }) => {
    const versions = k.reduce((sum, each) => sum + each, 0);
    return (
      [b, c, k].every((column) => column.length === n.length) &&
      b.every((maker) => maker < a.length) &&
      [l, g, f, v].every((column) => column.length === versions) &&
      [phone, wide].every(
        (labels) =>
          new Set(labels.map((each) => each[0])).size === labels.length && labels.every((each) => each[0] < n.length),
      )
    );
  }, "The chart's columns do not fit together");
