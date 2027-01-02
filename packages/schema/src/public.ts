import { z } from "zod";
import { bagSchema } from "./bag.ts";
import type { BagType, SubStyle } from "./bag-types.ts";
import { BAG_TYPES, CARRY_MODES } from "./bag-types.ts";
import { PUBLIC_URL_PATTERN } from "./public-url.ts";

/*
 * The full public catalogue export: everything the listing and bag pages may show, built by `packages/pipeline` from
 * `data/` only. Strict at every level and every string and list bounded, so a private field can never ride along
 * unnoticed; the deploy gate's check 1 walks this schema into `packages/deploy/public-surface.json`. Validate-only
 * checks throughout (no refine, transform or default), which check 1 requires. Only `publicCatalogueSchema` is
 * exported: the parts are reached through its shape.
 */

const slug = z
  .string()
  .min(1)
  .max(120)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
/**
 * Zod's URL check, run last in each URL's checks: it trims white space and strips tabs and line breaks from the value
 * before it parses it, so the patterns before it read the address as written (75 security r1, P2).
 */
const urlCheck = () => z.url({ protocol: /^https$/, hostname: z.regexes.domain });
/**
 * An `https://` URL with a host name (a dotted domain): never another scheme, a bare host or a local name. The
 * literal `https://` is required: Zod accepts `https:host` and `https:/host`, which a browser resolves against this
 * site. It must also follow the public URL rule (`PUBLIC_URL_PATTERN`, 35 r9): no control character, credentials,
 * port or fragment, and no query but an allow-listed one.
 */
const httpsUrl = z
  .string()
  .max(2048)
  .regex(/^https:\/\//)
  .regex(PUBLIC_URL_PATTERN)
  .check(urlCheck());
const isoDate = z.iso.date();
/**
 * A snapshot address whose archived page follows the public URL rule too: the snapshot prefix, then
 * `PUBLIC_URL_PATTERN` itself (its source without the leading `^`, keeping its `$`). Between them, a lookahead refuses
 * a dot segment (`/./`, `/../`, a trailing `/..`, or the same written `%2e`) anywhere in the archived page's path: a
 * browser removes those from the whole address, so `.../web/<timestamp>/https://host/../../../<another page>` would
 * open a snapshot of another page, or another part of the archive, than the one checked. A name that only contains
 * dots (`/.well-known/`, `/a..b`, `/...`) is not a dot segment and stays allowed.
 */
const ARCHIVED_PATTERN = new RegExp(
  `^https://web\\.archive\\.org/web/[0-9]{14}/(?![^?#]*/(?:\\.|%2[eE]){1,2}(?:[/?#]|$))${PUBLIC_URL_PATTERN.source.slice(1)}`,
);
/**
 * A saved copy of a cited page in the Wayback Machine, as its snapshot address:
 * `https://web.archive.org/web/<14-digit timestamp>/<the page's URL>`. The page's URL is written unescaped, as the
 * Wayback Machine writes it, and must itself be a published URL: `https://`, a public host, no credentials, port or
 * fragment, and no query but its host's listed one. So a preview token or credential cannot ride inside a copy.
 * Pages show it as a second link, "archived copy", after the source's own. Anything else (another archive, a Save
 * Page Now address, a short timestamp) is refused. `PUBLIC_URL_PATTERN` cannot apply to the whole address: it would
 * judge the archived page's query as the archive's.
 */
const archivedUrl = z.string().max(2048).regex(ARCHIVED_PATTERN).check(urlCheck());
/**
 * A page a figure was read from and the date of that check (docs/units.md says which page). `archived`,
 * left out when there is none, is the page's saved copy.
 */
const checkedSource = z.strictObject({
  name: z.string().min(1).max(200),
  url: httpsUrl,
  checked: isoDate,
  archived: archivedUrl.optional(),
});
const label = z.string().min(1).max(200);
const text = z.string().min(1).max(2000);
/** An ISO 4217 code as the maker lists it (`USD`). */
const currency = z.string().regex(/^[A-Z]{3}$/);
const exchangeRate = z.strictObject({ perUsd: z.number().positive(), date: isoDate });
/**
 * The currencies a list price may be in besides dollars. Each needs a dated rate in `data/exchange-rates.yaml`, and a
 * price in any currency without one stops the build, so a new currency is a reviewed change here.
 */
export const RATED_CURRENCIES = ["INR", "MYR", "JPY", "EUR", "GBP"] as const;
export const exchangeRatesSchema = z.partialRecord(z.enum(RATED_CURRENCIES), exchangeRate.extend({ source: httpsUrl }));
const wholeMm = z.int().positive().max(5000);

/**
 * A cited page: the publisher's name, the page title when on file, its address and, left out when there is none, its
 * saved copy.
 */
const sourceRef = z.strictObject({
  name: label,
  title: z.string().min(1).max(400).nullable(),
  url: httpsUrl,
  archived: archivedUrl.optional(),
});
/**
 * A reference-list entry: a cited page and its kind from `data/sources.yaml`, so a page can group the list. A source
 * of kind `own` (the owner's bag) is never cited and has no kind here.
 */
const referenceRef = sourceRef.extend({
  kind: z.enum(["review", "video", "forum", "retailer", "maker-page", "maker-other", "launch-coverage", "other"]),
});

/**
 * A weight in pounds (docs/units.md, rules 1 and 2): the maker's own figure as printed where the maker prints pounds;
 * our figure to two decimals where the maker prints ounces (with its wording in `asPrinted`, "27.4 oz" or
 * "3 lb 3.5 oz") or prints metric only (`converted`).
 */
const imperialWeight = z.strictObject({
  pounds: z.number().positive().max(250),
  asPrinted: z
    .string()
    .max(20)
    .regex(/^(?:\d{1,3} lb )?\d{1,4}(?:\.\d{1,2})? oz$/)
    .nullable(),
  converted: z.boolean(),
});
/** Set where neither the maker nor we took the weight: a review or a shop gives it, and `weightSource` names it. */
const weightFrom = z.literal("other-source").optional();
/** A size in inches, positive and under 100 in. */
const inches = z.number().positive().max(100);

/** What the maker prints in one unit system where the figure shown there is too far from it, with the page that does. */
const makerPrints = (figure: RegExp) =>
  z
    .strictObject({
      figure: z.string().max(40).regex(figure),
      /** The page is the maker's US one, and the figure shown is from another. */
      usPage: z.literal(true).optional(),
      source: checkedSource,
    })
    .optional();

/** A length range the maker prints in both systems, with its source. */
const lengthRange = z.strictObject({
  minMm: wholeMm,
  maxMm: wholeMm,
  minInches: inches,
  maxInches: inches,
  source: checkedSource,
});

/** Kept for consumers of older catalogue exports. The site now ranks bags at render time. */
const rank = z.strictObject({ position: z.int().positive().max(1000), of: z.int().positive().max(1000), line: label });

const shortName = label.regex(/^(?=\S)(?!.*\s$)[^<>@\p{C}]+$/u).optional();

/**
 * What a bag's page may call a state of it: a volume, or a word from this list. It is public, so it is never free text.
 * None can be a version's id or `expanded`, the other names in a drawing set's key. `Expanded` is for a lone expanded side.
 */
const DRAWING_STATE = /^(?:[1-9]\d{0,2}(?:\.[1-9])? L|Backpack|Expanded)$/;

/** Plain wording a card may show (maker phrase, zip term, material or device name): no markup, address or control character. */
const words = z
  .string()
  .min(1)
  .max(120)
  .regex(/^[^<>@\p{C}]+$/u);
/** A maker's printed maximum-load figure in metric (`11 kg`, `11.3 kg`, `5000 g`), keeping printed precision. */
const metricLoad = z
  .string()
  .max(20)
  .regex(/^(?:[1-9]\d*(?:\.\d{1,3})?|0\.\d{1,3}) kg$|^[1-9]\d{0,5} g$/);
/** A maker's printed maximum-load figure in pounds (`25 lb`, `25.5 lb`), keeping printed precision. */
const imperialLoad = z
  .string()
  .max(20)
  .regex(/^(?:[1-9]\d*(?:\.\d{1,3})?|0\.\d{1,3}) lb$/);
/**
 * A card fact's public shape: `source` is present only when a public page about this version states it (`basis: page`),
 * and `null` when it is the site's own dated call (`basis: ours`). A `null` fact means no public value is on record
 * (empty or a failed check), never a "no".
 */
const plainFact = <T extends z.ZodType>(value: T) =>
  z.strictObject({ value, source: checkedSource.nullable() }).nullable();
const wordedFact = <T extends z.ZodType>(value: T) =>
  z.strictObject({ value, words: words.nullable(), source: checkedSource.nullable() }).nullable();
/** Structured card facts for a build (11 rows; the "also" line waits for owner approval). */
const card = z.strictObject({
  opens: z
    .strictObject({
      value: z.enum(["clamshell_flat", "clamshell", "clamshell_partial", "front_panel", "top", "roll_top"]),
      words,
      source: checkedSource.nullable(),
    })
    .nullable(),
  laptopAccess: plainFact(z.enum(["own_compartment", "side_zip", "inside_main"])),
  /** Largest laptop that fits where the maker gives only sleeve dimensions: always names the device beside the size. */
  laptopFits: plainFact(z.strictObject({ inches: z.number().positive().max(30), device: words })),
  zips: z.array(z.strictObject({ words, source: checkedSource })).max(4),
  maxLoad: plainFact(
    z.strictObject({
      grams: z.int().positive().max(100_000),
      pounds: z.number().positive().max(250),
      metricAsPrinted: metricLoad.nullable(),
      imperialAsPrinted: imperialLoad.nullable(),
      converted: z.enum(["grams", "pounds"]).nullable(),
    }),
  ),
  hipBelt: wordedFact(z.enum(["none", "attachment_points", "included"])),
  loadLifters: plainFact(z.boolean()),
  frameSheet: wordedFact(z.boolean()),
  bottlePockets: wordedFact(
    z.strictObject({
      count: z.int().min(0).max(6),
      kind: z.enum([
        "stretch",
        "internal",
        "internal_stretch",
        "external",
        "external_access",
        "external_and_internal",
        "none",
      ]),
      form: z.enum(["zip_expandable", "fold_away"]).optional(),
    }),
  ),
  hiddenPocket: wordedFact(z.boolean()),
  luggagePassThrough: plainFact(z.boolean()),
});

const publicBuild = bagSchema.extend({
  /** The build's slug, name and maker within the public bounds (35 r9): checked before any text check scans them. */
  slug,
  name: label,
  brand: label,
  shortName,
  /** The maker's product page (for one build, the partner's page that sells it). */
  productUrl: httpsUrl.nullable(),
  /** The maker sells this build as a limited release. */
  limited: z.literal(true).optional(),
  discontinued: z.strictObject({ lastSeen: isoDate, archived: archivedUrl }).optional(),
  /** The list price as the maker lists it, in its currency. */
  listPrice: z
    .strictObject({ amount: z.number().positive().max(100_000), currency, rate: exchangeRate.optional() })
    .nullable(),
  dimensionsMm: z.strictObject({ height: wholeMm, width: wholeMm, depth: wholeMm }).nullable(),
  /** The volume the version expands to, larger than `capacityLitres`. Shown and filtered by, never ranked by. */
  expandsTo: z
    .strictObject({
      litres: bagSchema.shape.capacityLitres.unwrap(),
      source: checkedSource,
      /** The bag's outside at that volume, where the maker gives it: its page then draws the bag at both sizes. */
      size: z
        .strictObject({
          mm: z.strictObject({ height: wholeMm, width: wholeMm, depth: wholeMm }),
          inches: z.strictObject({ height: inches, width: inches, depth: inches, converted: z.boolean() }),
          source: checkedSource,
        })
        .optional(),
    })
    .optional(),
  /** The volume the version compresses to, smaller than `capacityLitres`. Used as `expandsTo` is. */
  compressesTo: z.strictObject({ litres: bagSchema.shape.capacityLitres.unwrap(), source: checkedSource }).optional(),
  /** Bag-page figures have independent checks and never enter comparisons. */
  packedSize: z
    .strictObject({
      mm: z.strictObject({ height: wholeMm, width: wholeMm, depth: wholeMm }),
      inches: z.strictObject({ height: inches, width: inches, depth: inches }),
      source: checkedSource,
    })
    .optional(),
  packedWeight: z
    .strictObject({
      // Below 3 g the two-decimal conversion would give 0.00 lb.
      grams: z.int().min(3).max(100_000),
      pounds: imperialWeight.shape.pounds,
      converted: z.literal(true),
      source: checkedSource,
    })
    .optional(),
  shoulderStrap: lengthRange.optional(),
  /** The waists a bag worn on its own waist strap fits. Not the strap's length, which leaves out the bag itself. */
  waistFit: lengthRange.optional(),
  /** The shell fabric as the maker writes it. */
  fabricAsNamed: text.nullable(),
  /**
   * The shell's listed fabrics (`data/materials.yaml`): the style (`ULTRA 400X`) and its family (`ULTRA X`), and the
   * maker's name where the fabric is the bag's maker's own.
   */
  shellFabrics: z.array(z.strictObject({ style: label, family: label, maker: label.optional() })).max(10),
  /** A second listed fabric the maker names beside the shell, in the same form; it never sets the build's `fabric`. */
  secondaryFabrics: z
    .array(z.strictObject({ style: label, family: label }))
    .min(1)
    .max(10)
    .optional(),
  /** The base panel's listed fabric, in the same form, shown after the others; it never sets the build's `fabric`. */
  baseFabric: z.strictObject({ style: label, family: label }).optional(),
  opening: text.nullable(),
  /** The largest laptop the maker says fits, as a nominal screen size in inches (a designation, not a measurement). */
  laptopInches: z.number().positive().max(30).nullable(),
  /** The country of manufacture, the page that states it and the date it was checked. */
  madeIn: z.strictObject({ country: label, source: sourceRef, checked: isoDate }).nullable(),
  /** The page the weight was read from and the date it was checked (only the weight: see the next four). */
  /** Who gives the volume, only when it was not read on a page of the maker's own. */
  capacitySource: checkedSource.optional(),
  /**
   * The volume is our own estimate: shown as one everywhere, never credited, and with no weight per litre. The pipeline
   * refuses an export that breaks this (`checkEstimate`), as the deploy gate allows no such check here.
   */
  capacityEstimated: z.literal(true).optional(),
  weightSource: checkedSource.nullable(),
  /** The page the list price was read from and the date it was checked. */
  priceSource: checkedSource.nullable(),
  /** The page the dimensions were read from and the date it was checked. */
  dimensionsSource: checkedSource.nullable(),
  /** The page the opening was read from and the date it was checked. */
  openingSource: checkedSource.nullable(),
  /** The page the laptop size was read from and the date it was checked. */
  laptopSource: checkedSource.nullable(),
  /** Structured card facts for listed builds; omitted on comparison builds that have none. */
  card: card.optional(),
  /** True where the metric figure was converted from the maker's imperial one. */
  converted: z.strictObject({ weight: z.boolean(), dimensions: z.boolean() }),
  /** The weight in pounds: the maker's own imperial figure where it prints one, else ours (docs/units.md). */
  imperialWeight,
  weightFrom,
  /** The weight the maker prints, "0.6 lb", where our pounds are too far from it. */
  makerPrintsWeight: makerPrints(/^(?:\d{1,3}(?:\.\d{1,3})? lb|(?:\d{1,3} lb )?\d{1,4}(?:\.\d{1,2})? oz)$/),
  /**
   * The size in inches, height by width by depth: the maker's own figures as printed where it prints inches, else
   * ours to one decimal (`converted`). Null where the size is not on file.
   */
  dimensionsInches: z.strictObject({ height: inches, width: inches, depth: inches, converted: z.boolean() }).nullable(),
  /** The size the maker prints, "9 × 21 × 14 in", where ours is too far from it in that unit system. */
  makerPrintsSize: makerPrints(/^\d{1,3}(?:\.\d{1,3})?(?: × \d{1,3}(?:\.\d{1,3})?){2} (?:cm|in)$/),
  /** Weight over capacity, to one decimal; null where the capacity is. */
  gramsPerLitre: z.number().positive().max(100_000).nullable(),
  rank: z.strictObject({ weight: rank, gramsPerLitre: rank }).nullable(),
  /**
   * The model's other builds with a published weight: `differenceGrams` is this build's weight minus theirs (negative:
   * this build is lighter). `converted` is true where that build's metric weight was converted from the maker's
   * imperial figure, and `imperialWeight` is its weight in pounds. `comparisonOnly` marks a build the data keeps only for comparison (`record: comparison`).
   */
  otherBuilds: z
    .array(
      z.strictObject({
        slug,
        name: label,
        shortName,
        weightGrams: z.int().positive().max(100_000),
        differenceGrams: z.int().min(-100_000).max(100_000),
        converted: z.boolean(),
        /** That build's weight in pounds, as `imperialWeight` has it. */
        imperialWeight,
        weightFrom,
        comparisonOnly: z.boolean(),
      }),
    )
    .max(20),
});

/**
 * A claim's cited page, with the version of the bag it covered when that is not the listed build ("first EDX",
 * "Cordura ballistic nylon version"); null when it covered the listed build or the data does not know which version it
 * covered. The card shows it after that source only.
 */
const claimSource = sourceRef.extend({ version: label.nullable() });

/**
 * An approved for, against or good-to-know line: its text, the builds note and its sources. How many reviews agree is
 * kept in data/ and never exported (site audit 0.16). The pipeline stops on a line with a build note whose source notes
 * neither name a version nor mark it unknown, so a version is never dropped silently; that rule is not a refinement
 * here, as the deploy gate refuses any callback check in a public schema (`schema-rewrite`).
 */
const claim = z.strictObject({
  appliesTo: z.array(slug).min(1).max(19).optional(),
  text,
  /** Which build the reviews covered, when not the listed one ("Also from a review of the X-Pac X50 build"). */
  buildNote: label.nullable(),
  sources: z.array(claimSource).min(1).max(20),
});

const photoHash = z.string().regex(/^[0-9a-f]{64}$/);
const photoPath = (format: string) =>
  z
    .string()
    .max(200)
    .regex(
      new RegExp(
        `^/photos/[a-z0-9]+(?:-[a-z0-9]+)*/[a-z0-9]+(?:-[a-z0-9]+)*-[0-9a-f]{8}-(?:640|64[1-9]|6[5-9][0-9]|[7-9][0-9]{2}|1[0-5][0-9]{2}|1600)\\.${format}$`,
      ),
    );
const photoLine = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .regex(/^[^<>@\p{C}]+$/u);
// A validate-only union exposes the sum bound to JSON Schema and the privacy wall, without callbacks.
const trimSide = z.int().min(0).max(450);
const photoTrim = z.union([
  z.strictObject({ left: trimSide.max(249), right: trimSide }),
  ...Array.from({ length: 201 }, (_, i) => z.strictObject({ left: z.literal(250 + i), right: trimSide.max(449 - i) })),
]);
const publicPhoto = z.strictObject({
  trim: photoTrim,
  paths: z.strictObject({
    avif: photoPath("avif"),
    webp: photoPath("webp"),
    avif_large: photoPath("avif"),
    webp_large: photoPath("webp"),
  }),
  widths: z.tuple([z.literal(640), z.int().min(641).max(1600)]),
  sha256: z.strictObject({ avif: photoHash, webp: photoHash, avif_large: photoHash, webp_large: photoHash }),
  alt: photoLine(240),
  caption: photoLine(240),
  viewer_caption: photoLine(483),
  versions: z
    .array(z.strictObject({ slug, name: label }))
    .min(1)
    .max(20),
  tile_label: z
    .string()
    .max(4240)
    .regex(/^[^<>@\p{C}]*$/u),
  credit_text: photoLine(120),
  credit_url: httpsUrl.optional(),
});

const publicModel = z.strictObject({
  slug,
  name: label,
  /** The maker: the model's own brand, which sorting by maker uses. */
  brand: label,
  /**
   * A second maker the model was made with (Carryology, on the EDX), left out when there is none. A collaborator named
   * on a model is a maker: it is listed with the makers and the model is listed under it.
   */
  collab: label.optional(),
  photos: z.array(publicPhoto).max(100).optional(),
  /** The pitch in the site's approved words, linked to the source it cites (no date: `decided` stays in `data/`). */
  pitch: z
    .strictObject({
      text: z
        .string()
        .min(1)
        .max(200)
        .regex(/^[^<>@\p{C}]+$/u),
      source: sourceRef,
    })
    .optional(),
  /** The bag's type by construction, whatever its maker calls it (ADR-0055). */
  category: z.enum(Object.keys(BAG_TYPES) as BagType[]),
  /**
   * One or two of its type's sub-styles, the main one first (ADR-0057), left out when none is supported; the pipeline
   * checks that they belong to the type and differ.
   */
  subStyles: z
    .array(z.enum(Object.values(BAG_TYPES).flat() as SubStyle[]))
    .min(1)
    .max(2)
    .optional(),
  /** Each way of carrying it the maker documents, needing nothing beyond what comes with the bag. */
  carryModes: z.array(z.enum(CARRY_MODES)).max(CARRY_MODES.length),
  buildClass: z.enum(["structured", "ultralight", "packable"]),
  /**
   * The site's own line drawings (`permission: own`) that exist, including up to three labelled interiors a set. A bag
   * has one set, true of every version. `version` marks the rows of a second set, true of that version only, and
   * `expanded` the rows of the bag at the size it expands to. `state` marks those of the bag in another state, such as
   * worn as a backpack, and is the caption its page gives them; no list draws one.
   */
  drawings: z
    .array(
      z.strictObject({
        view: z.enum(["front", "side", "back", "three-quarter", "packed", "open"]),
        // Keep the caption on one line on narrow phones and the matching alt text short.
        label: words.max(24).regex(/\S/).optional(),
        file: z
          .string()
          .max(200)
          .regex(/^drawings\/[a-z0-9]+(?:-[a-z0-9]+)*\/sketch\/[a-z0-9]+(?:-[a-z0-9]+)*\.svg$/),
        version: slug.optional(),
        expanded: z.literal(true).optional(),
        state: z.string().regex(DRAWING_STATE).optional(),
      }),
    )
    // Two sets of seven.
    .max(14),
  claims: z.strictObject({
    for: z.array(claim).max(30),
    against: z.array(claim).max(30),
    notes: z.array(claim).max(30),
  }),
  /** Approved statements: the maker's ("Maker says"), and those no page of the maker's is cited for ("Features"). */
  makerSays: z
    .array(
      z.strictObject({
        text,
        appliesTo: z.array(slug).min(1).max(20),
        sources: z.array(sourceRef).min(1).max(20),
        notMaker: z.literal(true).optional(),
      }),
    )
    .max(30),
  builds: z.array(publicBuild).min(1).max(20),
});

const publicSection = z.strictObject({
  id: slug,
  title: label,
  /** The date of the current revision. */
  updated: isoDate,
  /** The revision letter(s). */
  revision: z.string().regex(/^[A-Z]{1,3}$/),
  /**
   * The section's scope line. The selection rule, the approach note, the left-out bags and each model's sourcing line
   * stay in `data/` and are not exported: no page reads them (site audit 0.16).
   */
  intro: z.strictObject({ scope: text }),
  /** The listed builds' list prices, lowest and highest, one range per currency. */
  priceRanges: z
    .array(
      z.strictObject({ currency, min: z.number().positive().max(100_000), max: z.number().positive().max(100_000) }),
    )
    .max(10),
});

export const publicCatalogueSchema = z.strictObject({
  section: publicSection,
  /** Every model with all its builds: the bag pages. */
  models: z.array(publicModel).max(1000),
  /** The section listing: the same models with only the builds the section's rule admits. */
  listing: z.array(publicModel).max(1000),
  references: z.strictObject({
    makers: z.array(z.strictObject({ name: label, url: httpsUrl })).max(200),
    /**
     * Every page an exported For, Against or good-to-know line cites, each once, launch coverage aside: reviews, videos,
     * forum posts, retailer pages (an owner's review or the shop's own text) and maker pages (an owner's review or
     * the maker's own statement). `kind` tells them apart.
     */
    reviews: z.array(referenceRef).max(2000),
    /** Launch coverage cited by an exported line or maker statement, each once. */
    launchCoverage: z.array(referenceRef).max(500),
  }),
});

export type PublicCatalogue = z.infer<typeof publicCatalogueSchema>;
export type PublicModel = PublicCatalogue["models"][number];
export type PublicBuild = PublicModel["builds"][number];
export type PublicClaim = PublicModel["claims"]["for"][number];
export type PublicSection = PublicCatalogue["section"];
export type SourceRef = PublicModel["makerSays"][number]["sources"][number];
export type ClaimSourceRef = PublicClaim["sources"][number];
export type ReferenceRef = PublicCatalogue["references"]["reviews"][number];

/** The figures shared by a bag's rendered surfaces. Versions retain each endpoint's source and conversion flags. */
export interface BagEndpoint<T> {
  value: T;
  versions: readonly [PublicBuild, ...PublicBuild[]];
}

/**
 * One version's laptop entry in the comparison table, `words` its full form for screen readers when `text` is short.
 * `inches` is null for a laptop pocket with no size on record; `per` names the source when the laptop is one that
 * someone other than the maker says fits.
 */
export interface LaptopFigure {
  text: string;
  words?: string;
  inches: number | null;
  per?: string;
}

export type BagRange = readonly [BagEndpoint<number>, BagEndpoint<number>];

export interface BagSummary {
  versions: readonly [PublicBuild, ...PublicBuild[]];
  /** What the ranges, prices and rank cover: the versions on sale, or every version of a bag that has none. */
  current: readonly [PublicBuild, ...PublicBuild[]];
  /** Whether any version is on sale. Only then can the bag be marked best or weakest, or named lightest or heaviest. */
  onSale: boolean;
  count: number;
  weight: BagRange;
  pounds: BagRange;
  poundValues: readonly BagEndpoint<number>[];
  /** Over the versions whose maker gives a volume; null when none does. */
  capacity: BagRange | null;
  gramsPerLitre: BagRange | null;
  prices: readonly { currency: string; range: BagRange }[];
  priced: number;
  fabrics: readonly BagEndpoint<string>[];
  laptops: readonly BagEndpoint<LaptopFigure | null>[];
  openings: readonly BagEndpoint<string | null>[];
}
