import { z } from "zod";

const index = z.int().nonnegative();
const label = z.string().min(1);
/** A front drawing on this site, at the address the cards give it: its set's folder and file, and a hash of its bytes. */
const drawing = z.string().regex(/^\/drawings\/([a-z0-9-]+)\/sketch\/\1-sketch-front\.svg\?v=[0-9a-f]{6}$/);

/**
 * What the weight chart's popup adds to the chart's own data, in the order of that data's bags and versions. Makers and
 * fabrics are written once and named by their place.
 */
export const chartDetailsSchema = z.strictObject({
  makers: z.array(label).min(1),
  fabrics: z.array(label).min(1),
  bags: z
    .array(
      z.tuple([
        index,
        drawing.nullable(),
        z
          .array(
            z.tuple([
              // The version's name, empty for a bag's only version.
              z.string(),
              index,
              // The price as the cards show it, empty where none is listed.
              z.string(),
              // How many of the chart's points the version is: one for each fabric it is listed under.
              z.int().min(1).max(6),
            ]),
          )
          .min(1),
      ]),
    )
    .min(1),
});
export type ChartDetails = z.infer<typeof chartDetailsSchema>;

/** With the rule JSON Schema cannot hold, for the build and the deploy gate. */
export const checkedDetails = chartDetailsSchema.refine(
  ({ makers, fabrics, bags }) =>
    bags.every(
      ([maker, , versions]) => maker < makers.length && versions.every(([, fabric]) => fabric < fabrics.length),
    ),
  "Each maker and fabric must be in its list",
);
