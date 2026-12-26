import { z } from "zod";

/** Main body fabrics the catalogue tracks. A minimal list for the scaffold; the data model phase extends it. */
export const FABRICS = ["uhmwpe", "ecopak", "x-pac", "nylon", "polyester", "canvas"] as const;
export type Fabric = (typeof FABRICS)[number];

/**
 * A public catalogue bag: the smallest shape that exercises Zod 4 and its inferred types through the
 * toolchain. Strict, so a private field such as a price paid can never ride along unnoticed.
 */
export const bagSchema = z.strictObject({
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  name: z.string().min(1),
  brand: z.string().min(1),
  weightGrams: z.int().positive(),
  /** Null where the maker publishes none, which the data must state (`volume_l: not_stated`) with a check. */
  capacityLitres: z.number().positive().nullable(),
  fabric: z.enum(FABRICS),
  /** The other fabrics a build sold in more than one is listed under, after `fabric`; absent for a build in one. */
  alsoFabrics: z
    .array(z.enum(FABRICS))
    .min(1)
    .max(FABRICS.length - 1)
    .optional(),
});

export type Bag = z.infer<typeof bagSchema>;
