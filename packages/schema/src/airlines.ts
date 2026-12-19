import { z } from "zod";
import { fitSchema } from "./fit.ts";

const name = z
  .string()
  .max(100)
  .regex(/^[\p{L}0-9][\p{L}0-9 -]*$/u);
const figure = z.number().positive().max(1000);
const triple = z.tuple([figure, figure, figure]);
const unlimited = z.literal("inf");
const limit = z.union([figure, unlimited]).nullable();
const printed = z
  .array(z.enum(["metric", "imperial"]))
  .min(1)
  .max(2)
  .nullable();
const provenance = {
  read: z.iso.date(),
  from: z.enum(["quote", "page"]),
  lb: figure.nullable(),
};
const piece = {
  d: z.union([triple, unlimited]).nullable(),
  l: limit,
  kg: limit,
  units: z
    .strictObject({
      ...provenance,
      printed: z.strictObject({ d: printed, l: printed, kg: printed }),
      d_in: triple.nullable(),
      l_in: figure.nullable(),
      converted: z.array(z.enum(["d", "l", "kg", "d_in", "l_in", "lb"])).max(6),
    })
    .optional(),
};
const notes = z.array(z.string().max(2000)).max(100);
const airline = z.strictObject({
  n: name,
  r: fitSchema.shape.airlines.unwrap().element.shape.regions,
  co: z.strictObject(piece),
  pi: z.strictObject({ ...piece, us: z.boolean(), no: z.boolean() }),
  ckg: limit,
  cku: z
    .strictObject({
      ...provenance,
      printed: z.strictObject({ kg: printed }),
      converted: z.array(z.enum(["kg", "lb"])).max(2),
    })
    .optional(),
  notes: z.strictObject({ co: notes, pi: notes, gen: notes }),
  src: z
    .url({ protocol: /^https$/ })
    .max(2048)
    .regex(/^https:\/\/[a-z0-9.-]+\//i),
  v: z.iso.date().nullable(),
  seed: z.string().max(60).nullable(),
  quote: z.string().max(5000),
});
export type Airline = z.infer<typeof airline>;
export const airlinesSchema = z.array(airline).min(1).max(1000);
const words = z
  .string()
  .max(180)
  .regex(/^[^<>\p{Cc}]*$/u);
const comment = z.strictObject({ size: words, weight: words });
export const commentsSchema = z
  .array(
    z.strictObject({
      airline: name,
      checked: z.iso.date().nullable(),
      evidence: z.string().regex(/^[a-f0-9]{64}$/),
      co: comment,
      pi: comment,
      belowTotal: z.boolean().optional(),
      expires: z.iso.date().optional(),
    }),
  )
  .min(1)
  .max(1000);
export type AirlineComment = z.infer<typeof commentsSchema>[number];
