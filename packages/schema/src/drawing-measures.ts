import { z } from "zod";

// For input only, so `index.ts` exports just the types: the deploy gate allows no callbacks in what it exports.

const VIEWS = ["front", "side", "back", "iso"] as const;

/**
 * The views a set leaves out on purpose (`iso` is ¾): only for a signed-off front, side and ¾; front, back and ¾; front
 * and back; front and ¾; or front alone. The front anchors scale and alignment. Without it, only for a state signed off as a ¾ alone, or as
 * the side alone of a bag opened to a larger volume.
 */
export const absentViewsSchema = z
  .array(z.enum(VIEWS))
  .refine((none) =>
    ["back", "side", "side,iso", "side,back", "side,back,iso", "front,side,back", "front,back,iso"].includes(
      none.join(),
    ),
  );

/**
 * What the owner chose for a bag instead of what its published size gives, with the reason. In a bag's own set, `class`
 * is its drawing class and `length` the height it is drawn at, in mm. In a state's set, `length` is how long the state is
 * drawn: the front's body height, or a ¾'s longest inked side where that is its only view. For a side alone it is the
 * height the bag's own side is drawn at, since opening its zips makes a bag deeper and no taller.
 */
const chosen = z
  .strictObject({
    class: z.literal([300, 400, 600, 800]).optional(),
    length: z.int().positive().optional(),
    reason: z.string().regex(/\S/),
  })
  .refine((choice) => (choice.class === undefined) !== (choice.length === undefined));

/**
 * The versions drawn by this set, by their slugs, whose front is more than 12 % off the published proportions, and why. A
 * test holds the list to exactly those.
 */
const proportions = z.strictObject({
  versions: z.array(z.string().regex(/\S/)).min(1),
  reason: z.string().regex(/\S/),
});

/** Which drawing was measured: `measureMark` of its row in `prepared.json`. */
const of = z.string().regex(/^[0-9a-f]{8}$/);

/**
 * A bag's body in one view, in the raw drawing's units from the top left corner of its frame. `top` is the shell's top
 * edge (grab handles, top straps, shoulder-strap yokes and zip-pull bumps left out) and `bottom` the base's lowest edge
 * (feet loops, hanging shoulder straps, buckles and hip belts left out).
 *
 * `middle` is halfway between the body's left and right edges, where the maker would measure the bag: under a
 * messenger's flap, the body itself. Side pockets count. Flap corners, wings, tabs, handles, straps, buckles, zip pulls,
 * cords and hip belts do not, unless the maker counts them. Where the published sizes disagree with the drawing or each
 * other, the most trusted one is the reference.
 */
const body = z.strictObject({ of, top: z.number(), bottom: z.number(), middle: z.number() });

/**
 * What a person measured in one drawing set, and what the owner chose for it: `drawings/<set>/sketch/measures.json`. A redraw, or the same drawing in
 * another frame, must be measured again.
 */
export const drawingMeasuresSchema = z
  .strictObject({
    none: absentViewsSchema.optional(),
    /**
     * The product this bag is one size of, when its sizes fall in different classes: the same text in the own set of each,
     * which then share the largest one's class.
     */
    product: z
      .string()
      .regex(/^\S(?:.*\S)?$/)
      .optional(),
    chosen: chosen.optional(),
    /**
     * In litres, how full the bag's own set shows it, where that is more than the least it holds. Only its page's caption
     * says so, beside the bag in another state.
     */
    volume: z.number().positive().optional(),
    proportions: proportions.optional(),
    front: body
      .extend({
        /**
         * The body's edges, always for a bag wider than tall, whose width its drawing is scaled by. Else only for a bag
         * whose back is drawn lying down.
         */
        left: z.number().optional(),
        right: z.number().optional(),
      })
      .refine(({ left, right }) => (left === undefined) === (right === undefined))
      .optional(),
    side: body.optional(),
    back: body
      .extend({
        /**
         * For a back that is the bag's base or top, as on a duffel whose straps are there: it is drawn lying down, so its
         * upright line is the bag's depth. It is then drawn as wide as the front, by both bodies' edges.
         */
        upright: z.literal("depth").optional(),
        left: z.number().optional(),
        right: z.number().optional(),
      })
      .refine(({ upright, left, right }) => new Set([upright, left, right].map((n) => n === undefined)).size === 1)
      .optional(),
    /**
     * A ¾ is drawn in perspective, so its body has no place here. `length` is that of the body along its own long side,
     * straps and handles left out: only for a bag whose straps or handles stand differently in the front and the ¾. That
     * body is drawn as long as the front's (ADR-0061).
     */
    iso: z.strictObject({ of, length: z.number().positive() }).optional(),
  })
  .superRefine((set, ctx) => {
    const none = set.none ?? [];
    // A back or a ¾ that is neither measured nor in `none` may just not be drawn yet.
    const needed = none.includes("side") ? (["front", "back"] as const) : (["front", "side"] as const);
    for (const view of VIEWS) {
      const missing = needed.some((each) => each === view) && !none.includes(view) && !set[view];
      if (missing || (none.includes(view) && set[view])) ctx.addIssue({ code: "custom", path: [view] });
    }
  });

export type DrawingMeasures = z.infer<typeof drawingMeasuresSchema>;

/** What the export hands the build of the drawings, for the build only: it is not published. */
export interface DrawingInputs {
  /** Every drawing the bags' records name, those missing or not approved too. */
  declared: readonly {
    slug: string;
    drawings: readonly {
      view: string;
      file: string;
      version?: string | undefined;
      expanded?: true | undefined;
      state?: string | undefined;
    }[];
  }[];
  /** By drawing set. */
  measures: Readonly<Record<string, DrawingMeasures>>;
  /** The real path of every measures file read, for the build graph. */
  files: readonly string[];
}
