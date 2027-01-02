import { z } from "zod";

// Never published, so `index.ts` exports just the type: what it exports is the public surface the deploy gate checks.

const pageIn = (folder: string) => z.string().regex(new RegExp(`^/${folder}/[a-z0-9]+(?:-[a-z0-9]+)*$`));

/** `data/speed-pages.json`: the one page of each kind that the speed checks measure, for the kinds with many pages. */
export const speedPagesSchema = z.strictObject({
  "bag page": pageIn("bags"),
  "fabric note": pageIn("fabrics"),
});

export type SpeedPages = z.infer<typeof speedPagesSchema>;
