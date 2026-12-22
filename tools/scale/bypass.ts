/** Limits lifted in the experiment's copy only, never in the checkout: file, the source as it stands, what replaces it. */
export const BYPASS: readonly { file: string; from: string; to: string; what: string }[] = [
  {
    what: "sharing images are drawn by a browser and committed, which a synthetic bag has not been",
    file: "apps/web/vite.config.ts",
    from: "sharing: `${app}build/sharing`,",
    to: "",
  },
  {
    what: "1,000,000 B for each file read (data/sources.yaml passes it at about 570 bags)",
    file: "packages/deploy/src/repo-read.ts",
    from: "MAX_INPUT_BYTES = 1_000_000",
    to: "MAX_INPUT_BYTES = 100_000_000",
  },
  {
    what: "500 bags in the export",
    file: "packages/schema/src/public.ts",
    from: "z.array(publicModel).max(500)",
    to: "z.array(publicModel).max(50000)",
  },
  {
    what: "200 makers",
    file: "packages/schema/src/public.ts",
    from: "makers: z.array(z.strictObject({ name: label, url: httpsUrl })).max(200)",
    to: "makers: z.array(z.strictObject({ name: label, url: httpsUrl })).max(20000)",
  },
  {
    what: "2,000 reviews",
    file: "packages/schema/src/public.ts",
    from: "reviews: z.array(referenceRef).max(2000)",
    to: "reviews: z.array(referenceRef).max(200000)",
  },
  {
    what: "ranks up to 1,000",
    file: "packages/schema/src/public.ts",
    from: "position: z.int().positive().max(1000), of: z.int().positive().max(1000)",
    to: "position: z.int().positive().max(100000), of: z.int().positive().max(100000)",
  },
  {
    what: "39,999 B of HTML on a list page",
    file: "apps/web/build/backpack-size.ts",
    from: "    throw new Error(`${file}: the HTML is",
    to: "    console.warn(`LIMIT ${file}: the HTML is",
  },
  {
    what: "10,000 B of CSS on a page",
    file: "apps/web/build/site.ts",
    from: "      throw new Error(`the stylesheet is ${cssBytes} B",
    to: "      console.warn(`LIMIT the stylesheet is ${cssBytes} B",
  },
  {
    what: "a hand-kept drawing row stops the build once another bag sets its volume band's scale",
    file: "apps/web/src/drawing-scale.ts",
    from: "        throw new Error(\n          `The LISTING_FIT row for ${DRAWINGS[entry.model.slug]} changes nothing",
    to: "        console.warn(\n          `LIMIT The LISTING_FIT row for ${DRAWINGS[entry.model.slug]} changes nothing",
  },
];
