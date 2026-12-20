import { z } from "zod";

/**
 * The size budgets by route type (ADR-0017 amendment of 4 Dec 2026), read from `packages/deploy/route-budgets.json` by
 * `bun run size` and by the live post-deploy size check (packages/checks). A malformed file stops both: nothing is
 * measured against a budget that did not parse.
 */

/** Where the budget file sits, relative to the repository root. */
export const ROUTE_BUDGETS_FILE = "packages/deploy/route-budgets.json";

/** "14 kB" or "900 B"; a kB is 1,000 bytes, as size-limit reads it. Parsed to whole bytes. */
const size = z
  .string()
  .regex(/^\d+(?:\.\d+)? (?:B|kB)$/, 'a size is "<number> kB" or "<number> B"')
  .transform((text) => {
    const [number = "", unit] = text.split(" ");
    return Math.floor(Number(number) * (unit === "kB" ? 1000 : 1));
  })
  .pipe(z.number().int().positive());

/**
 * A pattern relative to the built site, matched with `path.matchesGlob`. No leading slash, no parent step and no
 * exclusion: each would let a pattern reach outside the site or quietly drop a page.
 */
const pattern = z
  .string()
  .min(1)
  .refine((p) => !p.startsWith("/") && !p.startsWith("!") && !p.split("/").includes(".."), {
    message: "a page pattern is relative to the built site, with no leading /, no .. and no ! exclusion",
  });

const routeTypeSchema = z.strictObject({
  description: z.string().min(1),
  pages: z.array(pattern).min(1),
  /** The HTML budget, in gzip and in Brotli. */
  html: size,
  /** The share of `html` at which a page fails: 1 for every committed route type (ADR-0017 amendments of 20 Dec 2026); values under 1 fail at that share. */
  failAt: z.number().gt(0).lte(1),
  /** Everything before `before` (the first section laid out lazily) must fit in `html`, compressed on its own. */
  fold: z.strictObject({ before: z.string().min(1), html: size }).optional(),
  javascript: z.strictObject({
    limit: size,
    /**
     * `before-widget-opens` counts the inline scripts, the scripts the page names and their static imports;
     * `widget-code-included` also counts every module those scripts can load with `import()` (ADR-0015).
     */
    counts: z.enum(["before-widget-opens", "widget-code-included"]),
  }),
  /** Listings print a forecast line (decision 4); these patterns name the drawings a card shows before its switch. */
  forecast: z.strictObject({ firstViewDrawings: z.array(pattern).min(1) }).optional(),
});

const fileCapSchema = z.strictObject({
  description: z.string().min(1),
  files: z.array(pattern).min(1),
  /** Each matching file on its own, at the larger of gzip and Brotli. */
  limit: size,
});

export const routeBudgetsSchema = z.strictObject({
  $comment: z.string().optional(),
  routeTypes: z
    .record(z.string().regex(/^[a-z]+(?:-[a-z]+)*$/), routeTypeSchema)
    .refine((types) => Object.keys(types).length > 0, { message: "at least one route type" }),
  files: z.array(fileCapSchema),
});

export type RouteBudgets = z.output<typeof routeBudgetsSchema>;
export type RouteType = RouteBudgets["routeTypes"][string];

/** The budgets in `text`, or each problem that stops them parsing, one line per problem. */
export function parseRouteBudgets(
  text: string,
): { ok: true; budgets: RouteBudgets } | { ok: false; problems: string[] } {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, problems: [`${ROUTE_BUDGETS_FILE}: not valid JSON`] };
  }
  const parsed = routeBudgetsSchema.safeParse(json);
  if (parsed.success) return { ok: true, budgets: parsed.data };
  return {
    ok: false,
    problems: parsed.error.issues.map(
      (issue) => `${ROUTE_BUDGETS_FILE}: ${issue.path.map(String).join(".") || "(root)"}: ${issue.message}`,
    ),
  };
}
