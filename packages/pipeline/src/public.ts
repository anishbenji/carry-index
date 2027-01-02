import type {
  Bag,
  DrawingInputs,
  DrawingMeasures,
  PublicBuild,
  PublicCatalogue,
  PublicClaim,
  PublicModel,
  ReferenceRef,
  SourceRef,
} from "@cj/schema";
import { exchangeRatesSchema, publicCatalogueSchema } from "@cj/schema";
import { z } from "zod";
import { inputReader } from "../../deploy/src/repo-read.ts";
import { claimVersionsSchema } from "../../schema/src/claim-versions.ts";
import { drawingMeasuresSchema } from "../../schema/src/drawing-measures.ts";
import { publicUrl } from "../../schema/src/public-url.ts";
import type { CatalogueInput } from "./catalogue.ts";
import {
  byCodeUnit,
  dataReader,
  exportFrom,
  isEstimate,
  NOT_STATED,
  readInput,
  SECTION_PATH,
  uniqueBuildIds,
  volumeShape,
} from "./catalogue.ts";
import { entryOf, InputError, idSchema, keyByLength, readYaml, readYamlOnce, zodProblems } from "./input-errors.ts";
import { brandIdSchema, galleryOf } from "./photos.ts";

/*
 * The full public catalogue export (`publicCatalogueSchema`): the listing and bag pages' content, from `data/` only.
 * `exportFrom` still decides which builds exist and which the section lists; this module adds each build's and
 * model's public facts, the section's text, the reference lists and the derived values, then checks every model,
 * build and the section against the strict schema, naming the file on the first failure.
 *
 * The stripping shapes below read only the keys the export is made from. Everything else in the files (migration
 * notes, legacy lines, wording and evidence notes, review disclosures, the owner's notes, sellers, affiliate
 * links) is never read. Lines and maker statements are exported only when `status: approved`.
 */

const BRANDS_PATH = "data/brands.yaml";
const MATERIALS_PATH = "data/materials.yaml";
const SOURCES_PATH = "data/sources.yaml";

const brandsFile = z.record(
  brandIdSchema,
  z.object({
    name: z.string().min(1),
    site: z.string().min(1),
    image_permission: z.object({ status: z.string().optional() }).optional(),
  }),
);
const materialsFile = z.record(
  idSchema,
  z.object({ name: z.string().min(1), family: z.string().min(1).optional(), maker: z.string().optional() }),
);
const sourcesFile = z.record(
  idSchema,
  z.object({
    url: z.string().optional(),
    kind: z.string().min(1),
    publisher: z.string().min(1),
    title: z.string().min(1).nullable().optional(),
    /** A saved copy of the page in the Wayback Machine; checked against `archivedUrl` when the source is cited. */
    archived: z.string().nullable().optional(),
  }),
);
const sectionFile = z.object({
  id: z.string(),
  title: z.string().min(1),
  rule: z.object({
    tests: z.array(z.string().min(1)).optional(),
    disqualifier: z.string().min(1).optional(),
  }),
  scope_note: z.string().min(1),
  approach_note: z.string().min(1).optional(),
  exclusions: z.array(z.object({ name: z.string().min(1), reason: z.string().min(1) })).optional(),
  revision: z.object({ letter: z.string(), date: z.iso.date() }),
});
// A build's `units` block (README-data.md): each figure as the maker prints it or as we converted it.
const from = z.enum(["maker", "converted"]);
// A weight may also be a review's or a shop's, where neither the maker nor we took it.
const weightFrom = z.enum(["maker", "other-source", "converted"]);
const triple = z.tuple([z.number().positive(), z.number().positive(), z.number().positive()]);
const notePage = { source: idSchema, us_page: z.literal(true).optional() };
const unitsShape = z.object({
  weight: z
    .object({
      maker_prints: z.object({ figure: z.string(), ...notePage }).optional(),
      metric: z.object({ g: z.number().positive().optional(), from: weightFrom }),
      imperial: z.object({ lb: z.number().positive(), shown: z.string().optional(), from: weightFrom }).optional(),
    })
    .optional(),
  dims: z
    .object({
      maker_prints: z
        .union([z.strictObject({ in: triple, ...notePage }), z.strictObject({ cm: triple, ...notePage })])
        .optional(),
      metric: z.object({ cm: triple.optional(), from }),
      imperial: z.object({ in: triple, from }).optional(),
    })
    .optional(),
});
const modelSchema = publicCatalogueSchema.shape.models.element;
const buildSchema = modelSchema.shape.builds.element;
const sectionSchema = publicCatalogueSchema.shape.section;
const referencesSchema = publicCatalogueSchema.shape.references;
const httpsUrl = referencesSchema.shape.makers.element.shape.url;
const referenceKind = referencesSchema.shape.reviews.element.shape.kind;
const archivedUrl = referencesSchema.shape.reviews.element.shape.archived.unwrap();

const centimetres = z
  .number()
  .min(0.1)
  .max(500)
  .refine((cm) => decimals(cm, 1));
const printedInches = buildSchema.shape.packedSize.unwrap().shape.inches.shape.height;
const packedShape = z
  .strictObject({
    dims_cm: z.strictObject({ h: centimetres, w: centimetres, d: centimetres }).optional(),
    dims_in: z.strictObject({ h: printedInches, w: printedInches, d: printedInches }).optional(),
    weight_with_cord_g: buildSchema.shape.packedWeight.unwrap().shape.grams.optional(),
  })
  .refine(({ dims_cm: cm, dims_in: inches, weight_with_cord_g: grams }) => {
    if (!cm || !inches) return !cm && !inches && grams !== undefined;
    return (["h", "w", "d"] as const).every((axis) => printedPair(cm[axis], inches[axis]));
  }, "packed size needs matching centimetres and inches");
const lengthRangeShape = z
  .strictObject({
    cm: z.tuple([centimetres, centimetres]),
    in: z.tuple([printedInches, printedInches]),
  })
  .refine(
    ({ cm, in: inches }) =>
      cm[0] < cm[1] && inches[0] < inches[1] && printedPair(cm[0], inches[0]) && printedPair(cm[1], inches[1]),
    "a length range needs increasing, matching lengths",
  );

/**
 * Card facts (task 111, Route B): every value says whether a public page about this version states it (`basis: page`,
 * with `source`, `read`, `quote`) or it is our own dated call (`basis: ours`, with `decided` and optional
 * `looked_at`). A check that failed stays on record (`{ failed, source }`) without a value.
 */
const publicCard = buildSchema.shape.card.unwrap().shape;
const cardWords = publicCard.opens.unwrap().shape.words;
const cardQuote = z
  .string()
  .min(1)
  .max(240)
  .regex(/^[^<>@\p{C}]+$/u);
const metricLoad = publicCard.maxLoad.unwrap().shape.value.shape.metricAsPrinted.unwrap();
const imperialLoad = publicCard.maxLoad.unwrap().shape.value.shape.imperialAsPrinted.unwrap();
const failedCheck = z.strictObject({ failed: z.iso.date(), source: idSchema });
const pageMeta = { basis: z.literal("page"), source: idSchema, read: z.iso.date(), quote: cardQuote };
const oursMeta = {
  basis: z.literal("ours"),
  decided: z.iso.date(),
  looked_at: z.array(idSchema).min(1).max(10).optional(),
};
const plainFactOf = <T extends z.ZodType>(value: T) =>
  z
    .strictObject({ value, ...pageMeta })
    .or(z.strictObject({ value, ...oursMeta }))
    .or(failedCheck)
    .nullable();
const wordedFactOf = <T extends z.ZodType>(value: T) =>
  z
    .strictObject({ value, words: cardWords.optional(), ...pageMeta })
    .or(z.strictObject({ value, words: cardWords.optional(), ...oursMeta }))
    .or(failedCheck)
    .nullable();
const opensFactOf = z
  .strictObject({ value: publicCard.opens.unwrap().shape.value, words: cardWords, ...pageMeta })
  .or(z.strictObject({ value: publicCard.opens.unwrap().shape.value, words: cardWords, ...oursMeta }))
  .or(failedCheck)
  .nullable();
const zipsShape = z.array(z.strictObject({ words: cardWords, ...pageMeta }).or(failedCheck)).max(4);
const cardShape = z.strictObject({
  opens: opensFactOf,
  laptop_access: plainFactOf(publicCard.laptopAccess.unwrap().shape.value),
  laptop_fits: plainFactOf(publicCard.laptopFits.unwrap().shape.value),
  zips: zipsShape,
  max_load: plainFactOf(z.strictObject({ metric: metricLoad.optional(), imperial: imperialLoad.optional() })),
  hip_belt: wordedFactOf(publicCard.hipBelt.unwrap().shape.value),
  load_lifters: plainFactOf(z.boolean()),
  frame_sheet: wordedFactOf(z.boolean()),
  bottle_pockets: wordedFactOf(publicCard.bottlePockets.unwrap().shape.value),
  hidden_pocket: wordedFactOf(z.boolean()),
  luggage_pass_through: plainFactOf(z.boolean()),
});
const pitchShape = z
  .strictObject({
    text: modelSchema.shape.pitch.unwrap().shape.text,
    basis: z.literal("ours"),
    decided: z.iso.date(),
    source: idSchema,
  })
  .or(failedCheck);

const variantShape = z.object({
  id: idSchema,
  name: z.string(),
  short_name: buildSchema.shape.shortName,
  page: idSchema.optional(),
  colourways: z.array(z.object({ page: idSchema.optional() })).optional(),
  record: z.enum(["full", "comparison"]).optional(),
  discontinued: z.literal(true).optional(),
  release: z.enum(["regular", "limited", "pre-launch"]).optional(),
  card: cardShape.optional(),
  link: z.object({ url: z.string() }).nullable().optional(),
  price: z
    .object({ amount: z.number().positive(), currency: z.string().regex(/^[A-Z]{3}$/) })
    .nullable()
    .optional(),
  dims_cm: z
    .object({ h: z.number().positive(), w: z.number().positive(), d: z.number().positive() })
    .nullable()
    .optional(),
  fabric: z
    .object({
      shell: z.array(idSchema),
      shell_as_written: z.string().min(1).optional(),
      secondary: z
        .array(idSchema)
        .min(1)
        .max(10)
        .refine((ids) => new Set(ids).size === ids.length)
        .optional(),
      base_material: idSchema.optional(),
    })
    .optional(),
  opening: z.string().min(1).nullable().optional(),
  laptop: z.object({ max_in: z.number().positive() }).nullable().optional(),
  made_in: z.string().min(1).nullable().optional(),
  checks: z
    .array(
      z.object({
        date: z.iso.date(),
        source: idSchema,
        // As `schema/carry-journal.schema.json` has it: required, and one of the three, so a missing or mistyped
        // basis stops the export instead of letting a check credit a field.
        basis: z.enum(["page", "sibling", "own"]),
        fields: z.array(z.string()),
      }),
    )
    .optional(),
  expands_to_l: buildSchema.shape.expandsTo.unwrap().shape.litres.optional(),
  compresses_to_l: buildSchema.shape.compressesTo.unwrap().shape.litres.optional(),
  expands_to_dims_cm: z.strictObject({ h: centimetres, w: centimetres, d: centimetres }).optional(),
  expands_to_dims_in: z.strictObject({ h: printedInches, w: printedInches, d: printedInches }).optional(),
  packed: packedShape.optional(),
  shoulder_strap: lengthRangeShape.optional(),
  waist_fit: lengthRangeShape.optional(),
  units: unitsShape.optional(),
  volume_l: volumeShape.nullable().optional(),
  weight_g: z.number().nullable().optional(),
});
type Variant = z.infer<typeof variantShape>;
const lineShape = z.object({
  id: idSchema,
  text: z.string().min(1),
  sources: z.array(idSchema).min(1),
  status: z.string().min(1),
});
const modelFile = z.object({
  model: z.object({
    id: idSchema,
    brand: idSchema,
    collab: idSchema.optional(),
    pitch: pitchShape.optional(),
    category: modelSchema.shape.category,
    sub_styles: modelSchema.shape.subStyles,
    carry_modes: modelSchema.shape.carryModes,
    build_class: z.enum(["structured", "ultralight", "packable"]),
    drawings: z
      .array(
        z
          .object({
            file: z.string(),
            kind: z.string().optional(),
            view: z.string(),
            permission: z.string(),
            label: z.string().optional(),
            version: idSchema.optional(),
            expanded: z.literal(true).optional(),
            state: modelSchema.shape.drawings.unwrap().shape.state,
          })
          .refine((row) => row.view !== "open" || row.kind === "drawing"),
      )
      .optional(),
    sourcing: z.string().min(1).optional(),
    photos: z.array(z.unknown()).max(100).optional(),
  }),
  variants: z.array(variantShape).min(1),
  claims: z
    .array(
      lineShape.extend({
        kind: z.enum(["pro", "con", "note"]),
        applies_to: z.array(idSchema).min(1).optional(),
        support: z.string().min(1),
        from_build: z.object({ label: z.string().min(1).optional() }).optional(),
        /**
         * Per source, which build it covered; only `version`, the short label the card shows, is exported. `version:
         * null`, written on purpose, says the data does not know which version the source covered: no label is shown.
         */
        source_notes: z
          .array(z.object({ source: idSchema, version: z.string().min(1).nullable().optional() }))
          .optional(),
      }),
    )
    .optional(),
  features: z.array(lineShape.extend({ applies_to: z.array(idSchema).min(1) })).optional(),
});
/** Approvals before the export filters out missing files. A redraw must preserve even a missing approved view. */
export function approvedUnscaledFiles(root: string): Set<string> {
  return new Set(
    readInput(root).models.flatMap(({ path, text }) =>
      (parseFile(modelFile, path, text).model.drawings ?? [])
        .filter((d) => d.permission === "own" && (d.view === "packed" || d.view === "open"))
        .map((d) => d.file),
    ),
  );
}

type ModelFile = z.infer<typeof modelFile>;
type Sources = z.infer<typeof sourcesFile>;

/**
 * What `data/sources.yaml` adds to `archivedUrl` for a pasted snapshot address: a fragment at the end, of non-space
 * characters only (its JSON schema's pattern ends `(?:#[^\s]*)?$`). The rest of the address is held to `archivedUrl`.
 */
const archivedFragment = z.string().regex(/^[^#]*(?:#\S*)?$/);
/** A Wayback Machine snapshot address up to the archived page's own URL. */
const SNAPSHOT_PREFIX = /^https:\/\/web\.archive\.org\/web\/(\d{8})\d{6}\//;

/**
 * Something the export left out, for the owner to decide on: a sentence about what the owner owns (`ownership`), or
 * a value no check's source covers, so it cannot be shown with its source (`no-source`).
 */
export interface Withheld {
  file: string;
  field: string;
  reason: "ownership" | "no-source";
}

export interface PublicInput extends CatalogueInput {
  section: string;
  sources: string;
  rates?: string;
  /** The drawing files that exist (`drawings/<set>/sketch/<name>.svg`); a declared drawing not here is left out. */
  drawings: ReadonlySet<string>;
}

/**
 * A URL from `data/` in the public URL rule's form (`publicUrl`, 35 r9): the fragment dropped; any query parameter not
 * allow-listed for its host, or credentials, stop the export, naming `where` (35 r10).
 */
function published(raw: string | undefined, where: string): string | undefined {
  if (raw === undefined) return undefined;
  try {
    return publicUrl(raw);
  } catch (error) {
    throw new InputError(`${where}: ${error instanceof Error ? error.message : "it is not a public URL"}`);
  }
}

/** Zod's issues as `field.path: code`, joined: the place and kind, never the message or value (35 r9). */
const issues = zodProblems;

function parseFile<T extends z.ZodType>(schema: T, path: string, text: string, read = readYaml): z.infer<T> {
  const result = schema.safeParse(read(path, text));
  if (!result.success) throw new InputError(`${path}: ${issues(result.error, schema)}`);
  return result.data;
}

/**
 * The editorial sentences on file that speak in the first person and may be published, each matched whole (after
 * typographic apostrophes are folded). This is the only place they are listed; anything else in the first person is
 * withheld (the filter fails closed). Found by running the export on `data/` on 29 Nov 2026; the four found then
 * narrated the selection or the research, so since 30 Nov 2026 (site audit 0.16) they are withheld too and the list
 * is empty.
 */
export const EDITORIAL_SENTENCES: readonly string[] = [];
const EDITORIAL: ReadonlySet<string> = new Set(EDITORIAL_SENTENCES);

/** U+2018, U+2019 and U+02BC read as a plain apostrophe. */
const foldApostrophes = (text: string): string => text.replace(/[‘’ʼ]/g, "'");
/** A first-person word: I (and I'm, I've, I'd, I'll), me, my, mine, we, us, our, ours. */
const FIRST_PERSON = /\b(?:i|me|my|mine|we|us|our|ours)\b/i;
/** A sentence that opens on an acquisition with its subject left out ("Owned since 2024.", "Picked one up."). */
const SUBJECTLESS = /^["'“(]?(?:owned|bought|got|picked|ordered|purchased|received)\b/i;

/**
 * Whether a sentence of the site's own text must be withheld: it has a first-person word or opens on a subject-less
 * acquisition, and it is not one of `EDITORIAL_SENTENCES`.
 */
function isWithheld(sentence: string): boolean {
  const folded = foldApostrophes(sentence).trim();
  if (EDITORIAL.has(folded)) return false;
  return FIRST_PERSON.test(folded) || SUBJECTLESS.test(folded);
}

/**
 * The text split into sentences, with the white space between them: a sentence ends at `.`, `!` or `?` followed by
 * white space and a capital letter (or an opening quote or bracket before one), so "approx. 22 L" stays one sentence.
 */
const SENTENCE_BREAK = /((?<=[.!?])\s+(?=["'“‘(]?[A-Z]))/;

/** The text split into what is kept, as written, and the withheld sentences, in order. */
function splitOwnership(text: string): { kept: string | null; withheld: string[] } {
  const parts = text.split(SENTENCE_BREAK);
  const kept: string[] = [];
  const withheld: string[] = [];
  for (let i = 0; i < parts.length; i += 2) {
    const sentence = parts[i] ?? "";
    if (isWithheld(sentence)) {
      withheld.push(sentence.trim());
      continue;
    }
    kept.push(kept.length === 0 ? sentence : `${parts[i - 1] ?? " "}${sentence}`);
  }
  const out = kept.join("").trim();
  return { kept: out === "" ? null : out, withheld };
}

/**
 * The text without its withheld sentences; null when nothing is left. Whole sentences only, never a clause, so
 * what is left reads as written.
 */
export function withoutOwnership(text: string): string | null {
  return splitOwnership(text).kept;
}

/** The sentences `withoutOwnership` withholds from the text, in order, each trimmed. */
export function withheldSentences(text: string): string[] {
  return splitOwnership(text).withheld;
}

/** The internal name, in any spacing, and an email address: neither may appear in exported text. */
const INTERNAL_NAME = /carry[\s_-]*index/i;
/**
 * An address shape with every part bounded at its RFC 5321 length (local part 64, label 63, at most ten labels), so
 * a scan is linear in the text (35 r9: the unbounded form was quadratic on a long run with no "@"). Stricter than
 * the deploy gate's scan, which also lets `icon@2x.png` through: any such shape stops the export.
 */
const EMAIL = /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63}){0,8}\.[A-Za-z]{2,63}/;
/** Whether `text` holds an address shape; linear in its length. */
export const hasEmail = (text: string): boolean => text.includes("@") && EMAIL.test(text);
/**
 * A currency amount, the sign or three-letter code before or after the number, with or without a space ("$215",
 * "215 $", "USD 215", "215USD"): prices come only from the structured price field, never from free text (35 r9).
 * The codes are all of ISO 4217 List One (current currencies, funds, and the X codes for metals and units) plus a few
 * withdrawn since 2023, not only the common ones, so "1200 RON" stops the export as "1200 USD" does (r19), and the two
 * everyday codes that are not in it: RMB (CNY) and NTD (TWD).
 */
const CURRENCY_CODES = `
  AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BGN BHD BIF BMD BND BOB BOV BRL BSD BTN BWP BYN BZD CAD CDF
  CHE CHF CHW CLF CLP CNY COP COU CRC CUC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD
  GNF GTQ GYD HKD HNL HRK HTG HUF IDR ILS INR IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KPW KRW KWD KYD KZT LAK LBP
  LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MXV MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN
  PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE SLL SOS SRD SSP STN SVC SYP SZL THB TJS
  TMT TND TOP TRY TTD TWD TZS UAH UGX USD USN UYI UYU UYW UZS VED VES VND VUV WST XAF XAG XAU XBA XBB XBC XBD XCD
  XCG XDR XOF XPD XPF XPT XSU XTS XUA XXX YER ZAR ZMW ZWG ZWL RMB NTD
`
  .trim()
  .split(/\s+/)
  .join("|");
// Before or after a number only a code on that list counts, so part and model codes do not ("#8 YKK zippers", "CTB26",
// "CPL24", "MPL22", "CHZ22").
// A sign is any Unicode currency symbol (\p{Sc}: $ £ € ¥ ₩ ₹ ₪ ₱ ₽ ฿ ₺ ₫ and the rest), so every code above that
// has a one-character sign is covered (35 r10); multi-letter signs ("kr", "Fr.") are not needed, as their codes are.
const CURRENCY_AMOUNT = new RegExp(
  `\\p{Sc}\\s?\\d|\\d\\s?\\p{Sc}|\\b(?:${CURRENCY_CODES})\\s?\\d|\\d\\s?(?:${CURRENCY_CODES})\\b`,
  "u",
);
/** Keys whose value is an address or a file path, not prose: a source's archived copy is an address too. */
const ADDRESS_KEYS: ReadonlySet<string> = new Set(["url", "productUrl", "file", "archived"]);

/**
 * Stops the export when any exported string names the internal name or holds an email address, or when the site's
 * own prose holds a sentence `withoutOwnership` would withhold or a currency amount. Each string leaf is read on its
 * own, so a newline or tab between two words cannot hide them. A cited page's `name` and `title` are a third
 * party's words ("Why I stopped carrying my old bag"), and URLs (a source's own and its archived copy's) and file
 * paths are addresses ("/en-us/"), so the first-person and currency checks are not applied to them; the other two
 * checks are.
 */
function assertPublicText(value: unknown, where: string): void {
  const visit = (node: unknown, path: string, prose: boolean): void => {
    if (typeof node === "string") {
      if (INTERNAL_NAME.test(node))
        throw new InputError(`${where}: ${path}: exported text names the internal project name`);
      if (hasEmail(node)) throw new InputError(`${where}: ${path}: exported text holds an email address`);
      if (!prose) return;
      if (node.split(SENTENCE_BREAK).some((part, i) => i % 2 === 0 && isWithheld(part))) {
        throw new InputError(
          `${where}: ${path}: exported text has a first-person sentence not on the allow-list (it may speak of what the owner owns)`,
        );
      }
      if (CURRENCY_AMOUNT.test(node)) throw new InputError(`${where}: ${path}: exported text holds a currency amount`);
      return;
    }
    if (Array.isArray(node)) {
      for (const [i, item] of node.entries()) visit(item, `${path}.${i}`, prose);
      return;
    }
    if (typeof node !== "object" || node === null) return;
    const isSource = "url" in node && "name" in node;
    for (const [key, inner] of Object.entries(node)) {
      const thirdParty = isSource && (key === "name" || key === "title");
      visit(inner, path === "" ? key : `${path}.${key}`, !thirdParty && !ADDRESS_KEYS.has(key));
    }
  };
  visit(value, "", true);
}

/** Weight over capacity, rounded to one decimal. */
export function gramsPerLitre(weightGrams: number, capacityLitres: number): number {
  return Math.round((weightGrams / capacityLitres) * 10) / 10;
}

/**
 * The export's list caps, from `publicCatalogueSchema` itself so the two cannot drift: at most so many models in the
 * bag pages and in the listing, and so many builds in each. Checked on what `exportFrom` found, before any build is
 * read or ranked (35 r14, P3).
 */
// An array's checks are only its length checks (`.min`, `.max`), which read no element, so they apply to any array.
const capped = (list: z.ZodArray, element: z.ZodType) =>
  z.array(element).check(...((list.def.checks ?? []) as z.core.$ZodCheck<unknown[]>[]));
const cappedModels = (list: z.ZodArray) =>
  capped(list, z.object({ builds: capped(modelSchema.shape.builds, z.unknown()) }));
const exportCaps = z.object({
  models: cappedModels(publicCatalogueSchema.shape.models),
  listing: cappedModels(publicCatalogueSchema.shape.listing),
});
/** Bound the listing before reading and exporting its versions. */
export const MAX_LISTED_BUILDS = 2000;

const GRAMS_PER_POUND = 453.59237;
const MM_PER_INCH = 25.4;
/**
 * How far a maker's imperial figure may sit from its metric one before the pair is taken for a typing slip. Only for
 * two figures the maker printed: a figure we converted must be the conversion, rounded as the rounding table says.
 */
const IMPERIAL_TOLERANCE = 0.04;
/** A maker's ounces as printed: "27.4 oz", or pounds and ounces, "3 lb 3.5 oz". */
const OUNCES_AS_PRINTED = /^(?:(\d{1,3}) lb )?(\d{1,4}(?:\.\d{1,2})?) oz$/;

const round = (value: number, places: number): number => Math.round(value * 10 ** places) / 10 ** places;
const decimals = (value: number, places: number): boolean => Math.abs(value - round(value, places)) < 1e-9;
/** A currency's decimal places from ISO 4217 as the platform knows it: 2 for most, 0 for yen. */
const minorDigits = (currency: string): number =>
  new Intl.NumberFormat("en-US", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
const near = (value: number, target: number): boolean => Math.abs(value - target) <= target * IMPERIAL_TOLERANCE + 1e-9;
/** On a small bag, a maker's rounding to whole centimetres alone passes 4%: 2.5 in (6.35 cm) printed as 7 cm. */
const nearSide = (inches: number, cm: number): boolean =>
  near(inches * MM_PER_INCH, cm * 10) || (Number.isInteger(cm) && Math.abs(inches * MM_PER_INCH - cm * 10) < 10);
/**
 * Whether `value` is `exact` rounded to `places` decimals (docs/units.md, rounding table): within half a step of it, so
 * a tie may round either way.
 */
const convertedTo = (value: number, exact: number, places: number): boolean =>
  Math.abs(value - exact) <= 0.5 * 10 ** -places + 1e-9;

const printedPair = (cm: number, inches: number): boolean => near(inches * MM_PER_INCH, cm * 10);

/**
 * The build's weight in pounds (docs/units.md, rules 1 and 2). The maker's own figure from `units.weight.imperial`
 * when the data has one, else ours from the grams, to two decimals, marked converted. Stops the build when the block
 * disagrees with `weight_g`, when the pounds are more than two decimals, when the maker's ounces are not its pounds or
 * are given for converted pounds, or when both systems, or the metric one with no imperial figure on file, are marked
 * converted. Two figures the maker printed may sit up to 4% apart; a converted one must be the other converted and
 * rounded (pounds to two decimals, grams to the whole gram). Messages name the field only, never a value (35 r10).
 */
function imperialWeightOf(variant: Variant, grams: number, where: string): PublicBuild["imperialWeight"] {
  const units = variant.units?.weight;
  const field = `${where}: units.weight`;
  if (units?.metric.g !== undefined && units.metric.g !== grams) throw new InputError(`${field} is not weight_g`);
  const imperial = units?.imperial;
  if (!imperial) {
    if (units?.metric.from === "converted") throw new InputError(`${field} is converted from pounds not on file`);
    return { pounds: round(grams / GRAMS_PER_POUND, 2), asPrinted: null, converted: true };
  }
  if (imperial.from === "converted" && units.metric.from === "converted") {
    throw new InputError(`${field} marks both systems converted`);
  }
  const sources = [units.metric.from, imperial.from];
  if (sources.includes("maker") && sources.includes("other-source")) {
    throw new InputError(`${field} mixes the maker's figure with another source's`);
  }
  if (!decimals(imperial.lb, 2)) throw new InputError(`${field}.imperial.lb has more than two decimals`);
  let asPrinted: string | null = null;
  // The maker's own figure in pounds: its ounces when it prints them, so grams are never worked out from pounds that
  // were already rounded off the ounces (27.4 oz is 776.78 g, 777 g; its 1.71 lb would give 776 g).
  let makerPounds = imperial.lb;
  // `shown` is the maker's own wording: pounds converted from the grams have none.
  if (imperial.shown !== undefined && imperial.from === "converted") {
    throw new InputError(`${field}.imperial.shown is on a converted weight`);
  }
  if (imperial.shown !== undefined) {
    const match = OUNCES_AS_PRINTED.exec(imperial.shown);
    if (!match) throw new InputError(`${field}.imperial.shown is malformed`);
    const ounces = Number(match[1] ?? 0) * 16 + Number(match[2]);
    if (!convertedTo(imperial.lb, ounces / 16, 2)) throw new InputError(`${field}.imperial.shown is not its pounds`);
    asPrinted = imperial.shown;
    makerPounds = ounces / 16;
  }
  if (imperial.from === "converted") {
    if (!convertedTo(imperial.lb, grams / GRAMS_PER_POUND, 2)) {
      throw new InputError(`${field}.imperial.lb is not weight_g converted to two decimals`);
    }
  } else if (units.metric.from === "converted") {
    // From the maker's figure on file, as tools/validate.py and the rounding table ("grams converted from pounds")
    // have it: its ounces when printed, else its pounds.
    if (!convertedTo(grams, makerPounds * GRAMS_PER_POUND, 0)) {
      const from = asPrinted === null ? "pounds" : "ounces";
      throw new InputError(`${field}.metric.g is not the maker's ${from} converted to the whole gram`);
    }
  } else if (!near(makerPounds * GRAMS_PER_POUND, grams)) {
    // The two figures the maker printed: its ounces when printed, never the pounds rounded off them (docs/units.md).
    throw new InputError(`${field}.imperial.${asPrinted === null ? "lb" : "shown"} is far from weight_g`);
  }
  return { pounds: imperial.lb, asPrinted, converted: imperial.from === "converted" };
}

/** Whether the weight is a review's or a shop's own, not the maker's (`other-source` in `units.weight`). */
const weightIsOtherSources = ({ units }: Variant): boolean =>
  [units?.weight?.metric.from, units?.weight?.imperial?.from].includes("other-source");

function weightFromOf(variant: Variant, where: string): Pick<PublicBuild, "weightFrom"> {
  if (!weightIsOtherSources(variant)) return {};
  // No page credits a comparison-only version's weight, so nothing would name the source.
  if (variant.record === "comparison")
    throw new InputError(`${where}: a comparison-only version cannot take its weight from another source`);
  return { weightFrom: "other-source" };
}

/**
 * The build's size in inches, height by width by depth, as `imperialWeightOf` does for the weight: the maker's own
 * inches when on file (as printed: 19.25, 17.875), else ours from the millimetres to one decimal; inches
 * on file marked converted are ours too, so they may carry one decimal only and must be the centimetres converted,
 * as centimetres marked converted must be the maker's inches converted, both to one decimal. A size in `units.dims` on
 * a build with no `dims_cm` stops the build.
 */
function dimensionsInchesOf(
  variant: Variant,
  mm: { height: number; width: number; depth: number } | null,
  where: string,
): PublicBuild["dimensionsInches"] {
  const units = variant.units?.dims;
  const field = `${where}: units.dims`;
  if (!mm) {
    if (units) throw new InputError(`${field} is on a build with no dims_cm`);
    return null;
  }
  const cm = [mm.height / 10, mm.width / 10, mm.depth / 10];
  if (units?.metric.cm?.some((value, i) => Math.abs(value - (cm[i] as number)) > 1e-9)) {
    throw new InputError(`${field} is not dims_cm`);
  }
  const imperial = units?.imperial;
  if (!imperial) {
    if (units?.metric.from === "converted") throw new InputError(`${field} is converted from inches not on file`);
    const [height, width, depth] = [mm.height, mm.width, mm.depth].map((v) => round(v / MM_PER_INCH, 1));
    return { height: height as number, width: width as number, depth: depth as number, converted: true };
  }
  if (imperial.from === "converted" && units.metric.from === "converted") {
    throw new InputError(`${field} marks both systems converted`);
  }
  // The rounding table limits our inches, converted from the centimetres, to one decimal; the maker's stay as printed.
  if (imperial.from === "converted" && imperial.in.some((v) => !decimals(v, 1))) {
    throw new InputError(`${field}.imperial.in has more than one decimal`);
  }
  if (imperial.from === "converted") {
    if (imperial.in.some((v, i) => !convertedTo(v, ((cm[i] as number) * 10) / MM_PER_INCH, 1))) {
      throw new InputError(`${field}.imperial.in is not dims_cm converted to one decimal`);
    }
  } else if (units.metric.from === "converted") {
    if (imperial.in.some((v, i) => !convertedTo(cm[i] as number, (v * MM_PER_INCH) / 10, 1))) {
      throw new InputError(`${field}.metric.cm is not the maker's inches converted to one decimal`);
    }
  } else if (imperial.in.some((v, i) => !nearSide(v, cm[i] as number))) {
    throw new InputError(`${field}.imperial.in is far from dims_cm`);
  }
  const [height, width, depth] = imperial.in;
  return { height, width, depth, converted: imperial.from === "converted" };
}

/**
 * What the maker prints beside our own figure (docs/units.md, "A maker's figure too far from ours"), in the one system
 * where the two differ. Stops the build when the two are close, or when the page is not one of the maker's that this
 * version's checks read for that figure.
 */
function makerPrintsOf(
  ctx: Context,
  variant: Variant,
  mm: { height: number; width: number; depth: number } | null,
  where: string,
): Pick<PublicBuild, "makerPrintsWeight" | "makerPrintsSize"> {
  const page = ({ source, us_page }: { source: string; us_page?: true | undefined }, field: string, at: string) => {
    const read = (variant.checks ?? []).filter(
      (c) => c.source === source && c.basis === "page" && c.fields.includes(field),
    );
    const ref = ctx.ref(source, at);
    const checked = read
      .map((c) => c.date)
      .sort()
      .at(-1);
    if (checked === undefined || !ref.kind.startsWith("maker-"))
      throw new InputError(`${at}.source is not a page of the maker's that ${field} was read from`);
    return {
      ...(us_page && { usPage: us_page }),
      source: { name: ref.name, url: ref.url, checked, ...copyOf(ref.archived) },
    };
  };
  const { weight, dims } = variant.units ?? {};
  const [noted, size] = [weight?.maker_prints, dims?.maker_prints];
  const found: Pick<PublicBuild, "makerPrintsWeight" | "makerPrintsSize"> = {};
  if (noted) {
    const at = `${where}: units.weight.maker_prints`;
    const ounces = OUNCES_AS_PRINTED.exec(noted.figure);
    const pounds = ounces ? Number(ounces[1] ?? 0) + Number(ounces[2]) / 16 : Number.parseFloat(noted.figure);
    if (near(pounds * GRAMS_PER_POUND, variant.weight_g as number))
      throw new InputError(`${at} is close to the figure shown`);
    found.makerPrintsWeight = { figure: noted.figure, ...page(noted, "weight_g", at) };
  }
  if (size) {
    const at = `${where}: units.dims.maker_prints`;
    const cm = "cm" in size ? size.cm : mm && [mm.height / 10, mm.width / 10, mm.depth / 10];
    const inches = "in" in size ? size.in : dims?.imperial?.in;
    if (!cm || !inches || cm.every((side, i) => nearSide(inches[i] as number, side)))
      throw new InputError(`${at} is close to the figure shown`);
    const figure = "in" in size ? `${size.in.join(" × ")} in` : `${cm.join(" × ")} cm`;
    found.makerPrintsSize = { figure, ...page(size, "dims_cm", at) };
  }
  return found;
}

/** A whole number of millimetres from centimetres, or an error naming the field when it is not one. */
function millimetres(cm: number, where: string): number {
  const mm = cm * 10;
  // The field only, never the value (35 r10).
  if (Math.abs(mm - Math.round(mm)) > 1e-6) throw new InputError(`${where} is not a whole number of millimetres`);
  return Math.round(mm);
}

type Credit = { date: string; source: string; ref: ReferenceRef };

class Context {
  readonly cited = new Map<string, ReferenceRef>();
  /** Every version's own pages, in every model file: a card may quote only its own version's. */
  readonly versionPages = new Set<string>();
  constructor(
    readonly sources: Sources,
    readonly rates: z.infer<typeof exchangeRatesSchema>,
    readonly withheld: (w: Withheld) => void,
  ) {}

  /** Text with its ownership sentences removed; each removal is reported. */
  text(value: string | undefined, file: string, field: string): string | null {
    if (value === undefined) return null;
    const kept = withoutOwnership(value);
    if (kept !== value.trim()) this.withheld({ file, field, reason: "ownership" });
    return kept;
  }

  /** A source by id, as a public reference; stops when it is not on file, has no https URL or is the owner's bag. */
  ref(id: string, where: string): ReferenceRef {
    const source = entryOf(this.sources, id);
    if (!source) throw new InputError(`${where}: source ${keyByLength(id)} is not in ${SOURCES_PATH}`);
    if (source.kind === "own")
      throw new InputError(`${where}: source ${keyByLength(id)} is the owner's own bag, never cited publicly`);
    // The source's key in the keyed file is shown by its length, as `zodProblems` shows it (35 r14, P1).
    const key = keyByLength(id);
    const url = httpsUrl.safeParse(published(source.url, `${SOURCES_PATH}: ${key}.url`));
    if (!url.success) throw new InputError(`${SOURCES_PATH}: ${key}.url: ${issues(url.error, httpsUrl)}`);
    const kind = referenceKind.safeParse(source.kind);
    if (!kind.success) throw new InputError(`${SOURCES_PATH}: ${key}.kind: ${issues(kind.error, referenceKind)}`);
    const ref: ReferenceRef = { name: source.publisher, title: source.title ?? null, url: url.data, kind: kind.data };
    if (source.archived === undefined || source.archived === null) return ref;
    const field = `${SOURCES_PATH}: ${key}.archived`;
    // Checked before `published` drops the fragment, so the export never passes an address the data validator refuses.
    const pasted = archivedFragment.safeParse(source.archived);
    if (!pasted.success) throw new InputError(`${field}: ${issues(pasted.error, archivedFragment)}`);
    // The public URL rule applies to the archived page's address: its query is that host's, not the archive's.
    const prefix = SNAPSHOT_PREFIX.exec(source.archived)?.[0] ?? "";
    const archived = archivedUrl.safeParse(prefix + published(source.archived.slice(prefix.length), field));
    if (!archived.success) throw new InputError(`${field}: ${issues(archived.error, archivedUrl)}`);
    // The copy must be of the page cited, so the second link shows what was checked, not some other page. Both are
    // compared in the URL parser's form (the bare site and the site with its "/" are one page); the copy keeps the
    // snapshot address as validated.
    if (new URL(archived.data.replace(SNAPSHOT_PREFIX, "")).href !== new URL(url.data).href) {
      throw new InputError(`${field}: is not a copy of the source's own page`);
    }
    return { ...ref, archived: archived.data };
  }

  /**
   * The latest-dated check covering `field` that is not a reading of the owner's own bag (by its basis or its
   * source's kind), with its source; on the same
   * date the later entry in the file wins, as the newer reading.
   */
  checkFor(variant: Variant, field: string, where: string): Credit | undefined {
    let latest: { date: string; source: string } | undefined;
    for (const check of variant.checks ?? []) {
      if (!check.fields.includes(field) || check.basis === "own" || entryOf(this.sources, check.source)?.kind === "own")
        continue;
      if (latest === undefined || check.date >= latest.date) latest = check;
    }
    return latest && { date: latest.date, source: latest.source, ref: this.ref(latest.source, where) };
  }

  /**
   * The check a figure links to. Where a maker's or a shop's page is the newest reading, the version's own product
   * page is linked instead if it was read for the figure too: readers get the brand's main site, not a regional store.
   * The newest reading stays where it is a page in the version's `colourways`, as that is the main site too; where the
   * weight is not the maker's own; and where the figure's note already links the product page, as printing something
   * too far from ours.
   */
  creditFor(variant: Variant, field: string, where: string): Credit | undefined {
    const newest = this.checkFor(variant, field, where);
    if (newest?.ref.kind !== "maker-page" && newest?.ref.kind !== "retailer") return newest;
    if (variantPages(variant).includes(newest.source)) return newest;
    if (field === "weight_g" && weightIsOtherSources(variant)) return newest;
    const { weight, dims } = variant.units ?? {};
    const noted = { weight_g: weight?.maker_prints, dims_cm: dims?.maker_prints }[field];
    if (noted?.source === variant.page) return newest;
    const own = (variant.checks ?? []).filter((check) => check.source === variant.page && check.basis === "page");
    return this.checkFor({ ...variant, checks: own }, field, where) ?? newest;
  }

  /**
   * The list price's check: the newest check covering `price` of any source, the owner's own bag included (on one
   * date the later entry wins). The price is published only when that check read the maker's or a retailer's own
   * page (`basis: page`, source kind `maker-page` or `retailer`); otherwise undefined, and the price is withheld, so
   * an amount from the owner's bag, a review or a sibling build never shows as a list price (fails closed).
   */
  listPriceCheck(variant: Variant, where: string): { date: string; ref: SourceRef } | undefined {
    const newest = newestCheck(variant, "price");
    if (newest?.basis !== "page") return undefined;
    const kind = entryOf(this.sources, newest.source)?.kind;
    if (kind !== "maker-page" && kind !== "retailer") return undefined;
    return { date: newest.date, ref: this.ref(newest.source, where) };
  }
}

/** The newest check covering `field`, of any source; on one date the later entry wins. */
function newestCheck(variant: Variant, field: string) {
  let newest: NonNullable<Variant["checks"]>[number] | undefined;
  for (const check of variant.checks ?? []) {
    if (check.fields.includes(field) && (newest === undefined || check.date >= newest.date)) newest = check;
  }
  return newest;
}

/** A source's archived copy as a field to spread in: nothing when it has none. */
const copyOf = (archived: string | undefined) => (archived === undefined ? {} : { archived });
const publicRef = ({ name, title, url, archived }: SourceRef): SourceRef => ({ name, title, url, ...copyOf(archived) });
const referenceOf = ({ name, title, url, kind, archived }: ReferenceRef): ReferenceRef => ({
  name,
  title,
  url,
  kind,
  ...copyOf(archived),
});

type CardInput = z.infer<typeof cardShape>;
type PageFact<T> = { value: T; words?: string | undefined; basis: "page"; source: string; read: string; quote: string };
type OursFact<T> = {
  value: T;
  words?: string | undefined;
  basis: "ours";
  decided: string;
  looked_at?: string[] | undefined;
};
type FailedFact = { failed: string; source: string };
type CardFact<T> = PageFact<T> | OursFact<T> | FailedFact | null;

const variantPages = (variant: Variant): string[] =>
  [variant.page, ...(variant.colourways ?? []).map((c) => c.page)].filter((p): p is string => p !== undefined);

function parseLoad(raw: string): {
  amount: number;
  grams: number;
  stepGrams: number;
  stepUnit: number;
} {
  const [numStr, unit] = raw.split(" ") as [string, "kg" | "g" | "lb"];
  const amount = Number(numStr);
  const places = numStr.includes(".") ? (numStr.split(".")[1]?.length ?? 0) : 0;
  const stepUnit = 10 ** -places;
  const unitGrams = unit === "kg" ? 1000 : unit === "g" ? 1 : GRAMS_PER_POUND;
  return { amount, grams: amount * unitGrams, stepGrams: stepUnit * unitGrams, stepUnit };
}

/**
 * Validates and exports a version's `card` block (Route B). Required on every listed build; optional on comparison
 * builds, though validated in full whenever present.
 */
function cardOf(ctx: Context, variant: Variant, where: string): PublicBuild["card"] {
  const { card } = variant;
  if (!card) {
    if (variant.record !== "comparison") throw new InputError(`${where}: a listed build needs a card block`);
    return undefined;
  }
  const own = new Set(variantPages(variant));
  const stopAt = (field: string, problem: string): never => {
    throw new InputError(`${where}: card.${field}: ${problem}`);
  };
  const pageSource = (field: string, sourceId: string, read: string) => {
    const ref = ctx.ref(sourceId, `${where}: card.${field}`);
    // Slip guard over declared product pages: prevents citing another version's page as `basis: page`.
    // Coverage of non-product pages (such as reviews) and quote-to-value agreement are checked in source review.
    if (ctx.versionPages.has(sourceId) && !own.has(sourceId))
      stopAt(field, "source is another version's page (use basis: ours)");
    return { name: ref.name, url: ref.url, checked: read, ...copyOf(ref.archived) };
  };
  const checkLookedAt = (field: string, ids: readonly string[] | undefined) => {
    for (const id of ids ?? []) ctx.ref(id, `${where}: card.${field}`);
  };
  const resolvePlain = <T, U = T>(
    field: string,
    entry: CardFact<T>,
    convert: (value: T) => U,
  ): { value: U; source: { name: string; url: string; checked: string; archived?: string } | null } | null => {
    if (entry === null) return null;
    if ("failed" in entry) {
      ctx.ref(entry.source, `${where}: card.${field}`);
      return null;
    }
    if (entry.basis === "page") {
      return { value: convert(entry.value), source: pageSource(field, entry.source, entry.read) };
    }
    checkLookedAt(field, entry.looked_at);
    return { value: convert(entry.value), source: null };
  };
  const resolveWorded = <T, U = T>(
    field: string,
    entry: CardFact<T>,
    forbidsWords: (value: T) => boolean,
    convert: (value: T) => U,
  ): {
    value: U;
    words: string | null;
    source: { name: string; url: string; checked: string; archived?: string } | null;
  } | null => {
    if (entry === null) return null;
    if ("failed" in entry) {
      ctx.ref(entry.source, `${where}: card.${field}`);
      return null;
    }
    if (forbidsWords(entry.value) && entry.words !== undefined) stopAt(field, "this value cannot carry words");
    if (entry.basis === "page") {
      return {
        value: convert(entry.value),
        words: entry.words ?? null,
        source: pageSource(field, entry.source, entry.read),
      };
    }
    checkLookedAt(field, entry.looked_at);
    return { value: convert(entry.value), words: entry.words ?? null, source: null };
  };

  const resolveOpens = (entry: CardInput["opens"]): NonNullable<PublicBuild["card"]>["opens"] => {
    if (entry === null) return null;
    if ("failed" in entry) {
      ctx.ref(entry.source, `${where}: card.opens`);
      return null;
    }
    if (entry.basis === "page") {
      return { value: entry.value, words: entry.words, source: pageSource("opens", entry.source, entry.read) };
    }
    checkLookedAt("opens", entry.looked_at);
    return { value: entry.value, words: entry.words, source: null };
  };

  const zips: NonNullable<PublicBuild["card"]>["zips"] = [];
  for (const item of card.zips) {
    if ("failed" in item) {
      ctx.ref(item.source, `${where}: card.zips`);
      continue;
    }
    zips.push({ words: item.words, source: pageSource("zips", item.source, item.read) });
  }

  return {
    opens: resolveOpens(card.opens),
    laptopAccess: resolvePlain("laptop_access", card.laptop_access, (v) => v),
    laptopFits: resolvePlain("laptop_fits", card.laptop_fits, (v) => v),
    zips,
    maxLoad: resolvePlain("max_load", card.max_load, ({ metric, imperial }) => {
      if (metric === undefined && imperial === undefined) stopAt("max_load", "no figure");
      const m = metric === undefined ? undefined : parseLoad(metric);
      const imp = imperial === undefined ? undefined : parseLoad(imperial);
      if (m !== undefined && imp !== undefined) {
        // Two printed figures must agree at the printed precision of at least one of them (25 lb / 11 kg passes;
        // 25 lb / 11.000 kg and 25 lb / 12 kg fail).
        const metricOk = Math.abs(imp.grams - m.grams) <= 0.5 * m.stepGrams + 1e-9;
        const imperialOk = Math.abs(m.grams / GRAMS_PER_POUND - imp.amount) <= 0.5 * imp.stepUnit + 1e-9;
        if (!metricOk && !imperialOk) stopAt("max_load", "the two load figures disagree at their printed precision");
      }
      const grams = m !== undefined ? Math.round(m.grams) : Math.round(imp?.grams ?? 0);
      const pounds = imp !== undefined ? imp.amount : round(grams / GRAMS_PER_POUND, 2);
      if (grams <= 0 || grams > 100_000) stopAt("max_load", "metric load is out of bounds");
      if (pounds <= 0 || pounds > 250) stopAt("max_load", "imperial load is out of bounds");
      return {
        grams,
        pounds,
        metricAsPrinted: metric ?? null,
        imperialAsPrinted: imperial ?? null,
        converted: metric === undefined ? ("grams" as const) : imperial === undefined ? ("pounds" as const) : null,
      };
    }),
    hipBelt: resolveWorded(
      "hip_belt",
      card.hip_belt,
      (v) => v === "none",
      (v) => v,
    ),
    loadLifters: resolvePlain("load_lifters", card.load_lifters, (v) => v),
    frameSheet: resolveWorded(
      "frame_sheet",
      card.frame_sheet,
      (v) => v === false,
      (v) => v,
    ),
    bottlePockets: resolveWorded(
      "bottle_pockets",
      card.bottle_pockets,
      (v) => v.kind === "none" || v.count === 0 || v.kind === "external_and_internal",
      (v) => {
        if ((v.kind === "none") !== (v.count === 0)) stopAt("bottle_pockets", "count and kind disagree");
        if (v.kind === "external_and_internal" && (v.count !== 2 || v.form !== undefined)) {
          stopAt("bottle_pockets", "external_and_internal requires count 2 and no form");
        }
        if (v.kind === "none" && v.form !== undefined) stopAt("bottle_pockets", 'a "none" entry cannot carry a form');
        return v;
      },
    ),
    hiddenPocket: resolveWorded(
      "hidden_pocket",
      card.hidden_pocket,
      (v) => v === false,
      (v) => v,
    ),
    luggagePassThrough: resolvePlain("luggage_pass_through", card.luggage_pass_through, (v) => v),
  };
}

function makerSite(id: string, site: string | undefined): string {
  const where = `${BRANDS_PATH}: ${keyByLength(id)}.site`;
  const url = httpsUrl.safeParse(published(site, where));
  if (!url.success) throw new InputError(`${where}: ${issues(url.error, httpsUrl)}`);
  return url.data;
}

/** The pitch with the source it cites, credited by that source's own name; a failed check omits it. */
function pitchOf(ctx: Context, { path, data }: { path: string; data: ModelFile }): PublicModel["pitch"] {
  const { pitch } = data.model;
  if (!pitch) return undefined;
  const ref = ctx.ref(pitch.source, `${path}: model.pitch`);
  if ("failed" in pitch) return undefined;
  return { text: pitch.text, source: publicRef(ref) };
}

/** The bag's outside at `expands_to_l`, in the maker's inches where it prints them, else ours to one decimal. */
function expandedSizeOf(variant: Variant, source: PublicBuild["dimensionsSource"], where: string) {
  const { dims_cm: closed, expands_to_l: litres, expands_to_dims_cm: cm, expands_to_dims_in: printed } = variant;
  if (!cm) {
    if (printed) throw new InputError(`${where}: expands_to_dims_in needs expands_to_dims_cm`);
    return undefined;
  }
  // Shown beside the smaller size, so it never stands alone or uncredited.
  if (!closed || litres === undefined || !source)
    throw new InputError(`${where}: expands_to_dims_cm needs dims_cm, expands_to_l and a check of its own`);
  if (printed && (["h", "w", "d"] as const).some((axis) => !printedPair(cm[axis], printed[axis])))
    throw new InputError(`${where}: expands_to_dims_in is far from expands_to_dims_cm`);
  const side = (axis: "h" | "w" | "d") => printed?.[axis] ?? round((cm[axis] * 10) / MM_PER_INCH, 1);
  return {
    mm: {
      height: millimetres(cm.h, `${where}: expands_to_dims_cm.h`),
      width: millimetres(cm.w, `${where}: expands_to_dims_cm.w`),
      depth: millimetres(cm.d, `${where}: expands_to_dims_cm.d`),
    },
    inches: { height: side("h"), width: side("w"), depth: side("d"), converted: !printed },
    source,
  };
}

function buildOf(
  ctx: Context,
  file: { path: string; data: ModelFile },
  bag: Bag,
  materials: z.infer<typeof materialsFile>,
  makers: readonly string[],
): PublicBuild {
  const variant = file.data.variants.find((v) => v.id === bag.slug);
  if (!variant) throw new InputError(`${file.path}: build ${bag.slug} is missing`);
  const where = `${file.path}: build ${variant.id}`;
  const listed = (id: string) => {
    const material = entryOf(materials, id);
    if (!material?.family)
      throw new InputError(`${where}: material ${keyByLength(id)} has no family in ${MATERIALS_PATH}`);
    return { style: material.name, family: material.family };
  };
  // The record's words ("Example Maker; mill not stated") stay in data/: only a name the bag already shows goes out.
  const shell = (id: string) => {
    const stated = entryOf(materials, id)?.maker?.replace(/(?: brand)?(?:;.*)?$/, "");
    const maker = makers.find((name) => name === stated);
    return { ...listed(id), ...(maker && { maker }) };
  };
  for (const check of variant.checks ?? []) {
    const source = entryOf(ctx.sources, check.source);
    if (!source) throw new InputError(`${where}: check source ${keyByLength(check.source)} is not in ${SOURCES_PATH}`);
    // A reading of the owner's own bag is `basis: own` on a source of kind `own`, and nothing else is either (35 r15,
    // P2): a copied maker check marked `own` would otherwise publish the own-bag reading credited to the maker.
    if ((check.basis === "own") !== (source.kind === "own")) {
      throw new InputError(`${where}: check basis and source kind disagree`);
    }
  }
  let discontinued: PublicBuild["discontinued"];
  if (variant.discontinued) {
    if (!variant.page) throw new InputError(`${where}: missing archived product page`);
    const archived = ctx.ref(variant.page, where).url;
    const day = SNAPSHOT_PREFIX.exec(archived)?.[1] ?? "";
    discontinued = { archived, lastSeen: `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}` };
  }
  const price = discontinued ? undefined : (variant.price ?? undefined);
  // A currency allows only its own decimals, at most two: yen has none, so ¥16,500.5 is a typo, not a price.
  const places = price ? Math.min(2, minorDigits(price.currency)) : 2;
  const scaled = (price?.amount ?? 0) * 10 ** places;
  if (price && Math.abs(scaled - Math.round(scaled)) > 1e-6) {
    throw new InputError(
      `${where}: price.amount has ${places === 0 ? `decimals, and ${price.currency} has none` : "more than two decimals"}`,
    );
  }
  const dims = variant.dims_cm ?? undefined;
  // A value is shown with the latest check that covers it; one that no check from a public source covers is left
  // out (made-in, opening, laptop) or shown without a source (weight, dimensions), and reported either way. A price
  // follows the stricter rule in `listPriceCheck`: withheld unless its newest check is a maker or retailer page.
  const sourced = (field: string, present: boolean) => {
    if (!present) return undefined;
    const check = ctx.creditFor(variant, field, where);
    if (!check) ctx.withheld({ file: file.path, field: `variants[${variant.id}].${field}`, reason: "no-source" });
    return check;
  };
  const checked = (c: { date: string; ref: SourceRef } | undefined) =>
    c ? { name: c.ref.name, url: c.ref.url, checked: c.date, ...copyOf(c.ref.archived) } : null;
  const weight = sourced("weight_g", true);
  if (weightFromOf(variant, where).weightFrom && (!weight || weight.ref.kind.startsWith("maker-")))
    throw new InputError(
      `${where}: weight_g is from another source, but the check it is credited to is missing or the maker's`,
    );
  const estimated = isEstimate(variant.volume_l);
  const unpublished = estimated || bag.capacityLitres === null;
  if (unpublished) {
    const check = newestCheck(variant, "volume_l");
    if (check?.basis !== "page" || entryOf(ctx.sources, check.source)?.kind !== "maker-page")
      throw new InputError(
        `${where}: volume_l: ${estimated ? "an estimate" : NOT_STATED} needs a check of the maker's page as its newest`,
      );
  }
  // The newest check, not `creditFor`: a maker's page has no credit line here, so a shop's name would just vanish.
  const sized = unpublished ? undefined : ctx.checkFor(variant, "volume_l", where);
  const capacitySource = sized && !sized.ref.kind.startsWith("maker-") ? checked(sized) : null;
  // Only a limited release is shown, and only with a public source for it; regular and pre-launch are not exported.
  const limited = sourced("release", variant.release === "limited") !== undefined;
  // The price alone fails closed: only the newest price check, and only a maker's or retailer's page (see
  // `listPriceCheck`); without one the amount is withheld with its source and reported.
  const priced = price === undefined ? undefined : ctx.listPriceCheck(variant, where);
  if (price !== undefined && !priced) {
    ctx.withheld({ file: file.path, field: `variants[${variant.id}].price`, reason: "no-source" });
  }
  const rate = price && price.currency !== "USD" ? entryOf(ctx.rates, price.currency) : undefined;
  if (price && price.currency !== "USD" && !rate)
    throw new InputError(`${where}: missing exchange rate for ${price.currency}`);
  const measured = sourced("dims_cm", dims !== undefined);
  const expanded = variant.expands_to_l;
  const expandedSource = checked(sourced("expands_to_l", expanded !== undefined));
  const compressed = variant.compresses_to_l;
  const compressedSource = checked(sourced("compresses_to_l", compressed !== undefined));
  const expandedSize = expandedSizeOf(
    variant,
    checked(sourced("expands_to_dims_cm", variant.expands_to_dims_cm !== undefined)),
    where,
  );
  const { dims_cm: cm, dims_in: inches, weight_with_cord_g: grams } = variant.packed ?? {};
  const lengthRange = (field: "shoulder_strap" | "waist_fit") => {
    const range = variant[field];
    const source = checked(sourced(field, range !== undefined));
    if (!range || !source) return undefined;
    return {
      minMm: millimetres(range.cm[0], `${where}: ${field}.cm[0]`),
      maxMm: millimetres(range.cm[1], `${where}: ${field}.cm[1]`),
      minInches: range.in[0],
      maxInches: range.in[1],
      source,
    };
  };
  const sizeSource = checked(sourced("packed.dims_cm", cm !== undefined));
  const cordSource = checked(sourced("packed.weight_with_cord_g", grams !== undefined));
  const shoulderStrap = lengthRange("shoulder_strap");
  const waistFit = lengthRange("waist_fit");
  const made = sourced("made_in", Boolean(variant.made_in));
  const opens = sourced("opening", Boolean(variant.opening));
  const laptop = sourced("laptop", variant.laptop?.max_in !== undefined);
  const dimensionsMm = dims
    ? {
        height: millimetres(dims.h, `${where}: dims_cm.h`),
        width: millimetres(dims.w, `${where}: dims_cm.w`),
        depth: millimetres(dims.d, `${where}: dims_cm.d`),
      }
    : null;
  const build: PublicBuild = {
    ...bag,
    ...(variant.short_name === undefined ? {} : { shortName: variant.short_name }),
    ...(limited && { limited: true as const }),
    ...(discontinued && { discontinued }),
    productUrl: discontinued ? null : (published(variant.link?.url, `${where}: link.url`) ?? null),
    listPrice:
      price && priced
        ? {
            amount: price.amount,
            currency: price.currency,
            ...(rate && { rate: { perUsd: rate.perUsd, date: rate.date } }),
          }
        : null,
    dimensionsMm,
    ...(expanded !== undefined &&
      expandedSource && {
        expandsTo: { litres: expanded, source: expandedSource, ...(expandedSize && { size: expandedSize }) },
      }),
    ...(compressed !== undefined &&
      compressedSource && { compressesTo: { litres: compressed, source: compressedSource } }),
    ...(cm &&
      inches &&
      sizeSource && {
        packedSize: {
          mm: {
            height: millimetres(cm.h, `${where}: packed.dims_cm.h`),
            width: millimetres(cm.w, `${where}: packed.dims_cm.w`),
            depth: millimetres(cm.d, `${where}: packed.dims_cm.d`),
          },
          inches: { height: inches.h, width: inches.w, depth: inches.d },
          source: sizeSource,
        },
      }),
    ...(grams !== undefined &&
      cordSource && {
        packedWeight: { grams, pounds: round(grams / GRAMS_PER_POUND, 2), converted: true, source: cordSource },
      }),
    ...(shoulderStrap && { shoulderStrap }),
    ...(waistFit && { waistFit }),
    fabricAsNamed: ctx.text(
      variant.fabric?.shell_as_written,
      file.path,
      `variants[${variant.id}].fabric.shell_as_written`,
    ),
    shellFabrics: (variant.fabric?.shell ?? []).map(shell),
    ...(variant.fabric?.secondary && { secondaryFabrics: variant.fabric.secondary.map(listed) }),
    ...(variant.fabric?.base_material && { baseFabric: listed(variant.fabric.base_material) }),
    opening: opens ? ctx.text(variant.opening ?? undefined, file.path, `variants[${variant.id}].opening`) : null,
    laptopInches: laptop ? (variant.laptop?.max_in ?? null) : null,
    madeIn:
      variant.made_in && made ? { country: variant.made_in, source: publicRef(made.ref), checked: made.date } : null,
    ...(capacitySource && { capacitySource }),
    ...(estimated && { capacityEstimated: true as const }),
    weightSource: checked(weight),
    priceSource: checked(priced),
    dimensionsSource: checked(measured),
    openingSource: checked(opens),
    laptopSource: checked(laptop),
    card: cardOf(ctx, variant, where),
    converted: {
      weight: variant.units?.weight?.metric.from === "converted",
      dimensions: variant.units?.dims?.metric.from === "converted",
    },
    imperialWeight: imperialWeightOf(variant, bag.weightGrams, where),
    ...weightFromOf(variant, where),
    dimensionsInches: dimensionsInchesOf(variant, dimensionsMm, where),
    ...makerPrintsOf(ctx, variant, dimensionsMm, where),
    // A rate worked out from an estimate would read as precise and could rank first, so there is none.
    gramsPerLitre: bag.capacityLitres === null || estimated ? null : gramsPerLitre(bag.weightGrams, bag.capacityLitres),
    rank: null,
    otherBuilds: file.data.variants
      .filter((other) => other.id !== variant.id && typeof other.weight_g === "number")
      .map((other) => ({
        slug: other.id,
        name: other.name,
        ...(other.short_name === undefined ? {} : { shortName: other.short_name }),
        weightGrams: other.weight_g as number,
        differenceGrams: bag.weightGrams - (other.weight_g as number),
        converted: other.units?.weight?.metric.from === "converted",
        imperialWeight: imperialWeightOf(other, other.weight_g as number, `${file.path}: build ${other.id}`),
        ...weightFromOf(other, `${file.path}: build ${other.id}`),
        comparisonOnly: other.record === "comparison",
      })),
  };
  const result = buildSchema.safeParse(build);
  if (!result.success) throw new InputError(`${where}: ${issues(result.error, buildSchema)}`);
  return result.data;
}

function modelOf(
  ctx: Context,
  brands: z.infer<typeof brandsFile>,
  file: { path: string; data: ModelFile },
  base: { slug: string; name: string; brand: string; collab?: string | undefined },
  builds: PublicBuild[],
  drawingFiles: ReadonlySet<string>,
): PublicModel {
  const { path, data } = file;
  const listedVariants = data.variants.filter((variant) => variant.record !== "comparison");
  const names = new Set<string>();
  for (const variant of data.variants) {
    if (variant.short_name === undefined) {
      const needsName =
        variant.record === "comparison" ? typeof variant.weight_g === "number" : listedVariants.length > 1;
      if (needsName) {
        throw new InputError(`${path}: build ${variant.id}: short_name is required`);
      }
      continue;
    }
    const key = variant.short_name.toLowerCase();
    if (names.has(key)) throw new InputError(`${path}: build ${variant.id}: short_name is repeated`);
    names.add(key);
  }
  // A version whose country no source states is shown without one, so only known countries can disagree.
  const countries = new Set(listedVariants.flatMap((variant) => variant.made_in ?? []));
  if (countries.size > 1) throw new InputError(`${path}: made_in differs between listed versions`);
  // Validate comparison builds' cards too if present, so an invalid card never slips past the export unchecked.
  for (const variant of data.variants) {
    if (variant.record === "comparison" && variant.card !== undefined) {
      const cmpCard = cardOf(ctx, variant, `${path}: build ${variant.id}`);
      assertPublicText(cmpCard, `${path}: build ${variant.id}`);
    }
  }
  const claims: PublicModel["claims"] = { for: [], against: [], notes: [] };
  const versionScope = claimVersionsSchema(builds.map((b) => b.slug));
  const group = { pro: claims.for, con: claims.against, note: claims.notes } as const;
  for (const line of data.claims ?? []) {
    const where = `${path}: claim ${line.id}`;
    const idsForClaim = line.applies_to;
    if (idsForClaim && !versionScope.safeParse(idsForClaim).success) {
      throw new InputError(`${where}: applies_to must name distinct public versions of this bag, fewer than all`);
    }
    if (line.status !== "approved") continue;
    const ids = [...new Set(line.sources)];
    const sources = ids.map((id) => ctx.ref(id, where));
    const text = ctx.text(line.text, path, `claims[${line.id}].text`);
    // The support count stays in data/ (site audit 0.16: pages never count the evidence), but a line whose support
    // speaks of the owner's own bag is still left out whole.
    const support = ctx.text(line.support, path, `claims[${line.id}].support`);
    if (text === null || support === null) continue;
    for (const source of sources) ctx.cited.set(source.url, source);
    // A source's version is shown after that source on the card; a note's other text stays in data/. Only a usable
    // non-blank public label or an explicit `version: null` (unknown version) counts as stated: whitespace or a
    // version removed by the ownership filter does not.
    const versions = new Map<string, string>();
    let stated = false;
    for (const [i, note] of (line.source_notes ?? []).entries()) {
      if (note.version === undefined) continue;
      if (!ids.includes(note.source)) {
        throw new InputError(
          `${where}: source_notes[${i}] names a version but its source is not one of the line's sources`,
        );
      }
      if (note.version === null) {
        stated = true;
        continue;
      }
      const version = ctx.text(note.version, path, `claims[${line.id}].source_notes[${i}].version`);
      if (version !== null && version.trim() !== "") {
        versions.set(note.source, version);
        stated = true;
      }
    }
    const buildNote = ctx.text(line.from_build?.label, path, `claims[${line.id}].from_build.label`);
    // The card shows a line's other versions only on its sources, so any cross-build claim (even if its label was
    // removed by the ownership filter) whose sources neither name a usable version nor say on purpose that it is
    // unknown would drop the version silently.
    if (line.from_build !== undefined && !stated) {
      throw new InputError(
        `${where}: from_build is set but no source note names a version or marks it unknown (version: null)`,
      );
    }
    const claim: PublicClaim = {
      ...(idsForClaim && { appliesTo: idsForClaim }),
      text,
      buildNote,
      sources: sources.map((source, i) => ({ ...publicRef(source), version: versions.get(ids[i] ?? "") ?? null })),
    };
    group[line.kind].push(claim);
  }
  const makerSays: PublicModel["makerSays"] = [];
  for (const feature of data.features ?? []) {
    if (feature.status !== "approved") continue;
    const where = `${path}: maker statement ${feature.id}`;
    const unknown = feature.applies_to.filter((id) => !data.variants.some((v) => v.id === id));
    if (unknown.length) throw new InputError(`${where}: applies_to names unknown build ${unknown.join(", ")}`);
    // Comparison variants have no selectable pane.
    const appliesTo = builds.filter((b) => feature.applies_to.includes(b.slug)).map((b) => b.slug);
    if (!appliesTo.length) throw new InputError(`${where}: applies_to covers no public build`);
    const sources = [...new Set(feature.sources)].map((id) => ctx.ref(id, where));
    const text = ctx.text(feature.text, path, `features[${feature.id}].text`);
    if (text === null) continue;
    for (const source of sources) if (source.kind === "launch-coverage") ctx.cited.set(source.url, source);
    const notMaker = !sources.some((source) => source.kind.startsWith("maker-"));
    makerSays.push({ text, appliesTo, sources: sources.map(publicRef), ...(notMaker && { notMaker }) });
  }
  const drawings = drawingsOf(base.slug, data.model.drawings ?? [], builds, drawingFiles);
  const pitch = pitchOf(ctx, file);
  const photos = galleryOf(
    path,
    { ...data.model, photos: data.model.photos },
    brands,
    listedVariants.map((v) => ({ slug: v.id, name: v.short_name ?? v.name })),
  );
  const model = {
    ...base,
    ...(photos.length === 0 ? {} : { photos }),
    ...(pitch === undefined ? {} : { pitch }),
    category: data.model.category,
    ...(data.model.sub_styles === undefined ? {} : { subStyles: data.model.sub_styles }),
    carryModes: data.model.carry_modes,
    buildClass: data.model.build_class,
    drawings,
    claims: { for: claims.for, against: claims.against, notes: claims.notes },
    makerSays,
    builds,
  };
  const result = modelSchema.safeParse(model);
  if (!result.success) throw new InputError(`${path}: ${issues(result.error, modelSchema)}`);
  assertPublicText(result.data, path);
  return result.data;
}

type DrawingRow = NonNullable<ModelFile["model"]["drawings"]>[number];
type ShownDrawing = Pick<DrawingRow, "view" | "file" | "label" | "version" | "expanded" | "state">;

/** The rows of one drawing set that the site may show, after checking its open and packed views. */
function setDrawings(slug: string, declared: readonly DrawingRow[], drawingFiles: ReadonlySet<string>): ShownDrawing[] {
  const open = declared.filter((d) => d.view === "open");
  const packed = declared.filter((d) => d.view === "packed");
  if (packed.length && packed.length + open.length > 1)
    throw new InputError(`${slug}: packed must be the only unscaled drawing`);
  if (open.length > 3) throw new InputError(`${slug}: at most three open drawings`);
  if (new Set(open.map((d) => d.file)).size !== open.length)
    throw new InputError(`${slug}: duplicate open drawing file`);
  const labels = new Set<string>();
  const owned = (view: string) => declared.some((d) => d.view === view && d.permission === "own");
  for (const d of declared) {
    if ((d.view === "open") !== (d.label !== undefined))
      throw new InputError(`${slug}: only open drawings require a label`);
    if (d.view === "open") {
      if (d.permission !== "own") throw new InputError(`${slug}: open drawing must be owned`);
      const label = d.label?.trim().toLowerCase();
      if (!label) throw new InputError(`${slug}: open drawing requires a label`);
      if (labels.has(label)) throw new InputError(`${slug}: duplicate open drawing label`);
      labels.add(label);
    }
    // The site takes a set without a side or a back only when neither is recorded, so a lost back must not look like one.
    const needed = d.view === "packed" || d.view === "open" || (d.view === "back" && !owned("side"));
    if (needed && d.permission === "own" && !drawingFiles.has(d.file))
      throw new InputError(`${slug}: missing ${d.view} drawing ${d.file}`);
  }
  for (let n = 1; n <= open.length; n++) {
    const suffix = n === 1 ? "-sketch-open.svg" : `-sketch-open-${n}.svg`;
    if (!open.some((d) => d.file.endsWith(suffix)))
      throw new InputError(`${slug}: expected a file ending in ${suffix}`);
  }
  const views = new Set<string>();
  return declared
    .filter(
      (d) =>
        d.permission === "own" &&
        drawingFiles.has(d.file) &&
        (d.view === "open" || (!views.has(d.view) && views.add(d.view))),
    )
    .map((d) => ({ view: d.view, file: d.file, ...(d.label === undefined ? {} : { label: d.label }) }));
}

/** The views a bag drawn at two sizes needs at both. */
const EXPANDED_VIEWS = ["front", "side", "back", "three-quarter", "open"] as const;

/**
 * A bag's drawings: its own set, then any set true of one version only (`version`), the bag at the size it expands to
 * (`expanded`) and, for a bag with one version, the bag in each other `state`. Sets are shown beside each other, so with a second one every drawing of the bag must be owned and on file. The bag's two sizes come
 * together or not at all: an outside size needs its drawings, the drawings need the size, and both sizes need the same
 * views, every one of `EXPANDED_VIEWS` among them. A state may be the side alone, of the bag opened to a larger volume: those
 * go from the smallest up, each under its volume, or `Expanded` where the bag has only one.
 */
function drawingsOf(
  slug: string,
  declared: readonly DrawingRow[],
  builds: readonly PublicBuild[],
  drawingFiles: ReadonlySet<string>,
): ShownDrawing[] {
  const own = declared.filter((d) => !d.version && !d.expanded && !d.state);
  const setOf = (d: DrawingRow) => (d.expanded ? "expanded" : (d.state ?? d.version));
  const others = declared.filter((d) => !own.includes(d));
  const sets = new Set(others.map(setOf));
  const lost = sets.size && declared.find((d) => d.permission !== "own" || !drawingFiles.has(d.file));
  if (lost) throw new InputError(`${slug}: ${lost.file} must be owned and on file`);
  const shown = setDrawings(slug, own, drawingFiles);
  const levels: string[] = [];
  for (const name of sets) {
    const rows = others.filter((d) => setOf(d) === name);
    const [{ version, expanded, state }] = rows as [DrawingRow];
    if (expanded && rows.some((d) => d.version))
      throw new InputError(`${slug}: a drawing is of one version or of the expanded bag, not both`);
    if (rows.some((d) => d.state && (d.version || d.expanded)))
      throw new InputError(`${slug}: a drawing of a state is not of a version or of the expanded bag too`);
    if (state && builds.length > 1) throw new InputError(`${slug}: a drawing state is for a bag with one version`);
    // The page names the bag's usual set by its volume, and its size gives every set their scale.
    if (state && builds.some((b) => b.capacityLitres === null || !b.dimensionsMm))
      throw new InputError(`${slug}: a drawing state needs the bag's volume and its size`);
    if (state && new Set(rows.map((d) => (d.view === "open" ? d.file : d.view))).size !== rows.length)
      throw new InputError(`${slug}: a drawing state has a view twice`);
    // As `loadDrawings` has it: a state whose only view to scale is its side, whatever open views stand beside it.
    const scaled = rows.filter((d) => d.view !== "open" && d.view !== "packed");
    if (state && scaled.every((d) => d.view === "side") && scaled.length) levels.push(state);
    if (version && !builds.some((b) => b.slug === version))
      throw new InputError(`${slug}: a drawing names unknown build ${version}`);
    const set = setDrawings(slug, rows, drawingFiles);
    shown.push(
      ...set.map((d) => ({
        ...d,
        ...(version && { version }),
        ...(expanded && { expanded }),
        ...(state && { state }),
      })),
    );
  }
  if (sets.size && (!own.length || builds.every((b) => sets.has(b.slug))))
    throw new InputError(`${slug}: the bag's own drawings must be true of at least one version`);
  if (sets.has("Expanded") && levels.join() !== "Expanded")
    throw new InputError(`${slug}: only a bag's one expanded side is called Expanded, and several go by their volumes`);
  const volumes = [builds[0]?.capacityLitres ?? 0, ...levels.map(Number.parseFloat).filter(Number.isFinite)];
  if (levels.length && volumes.some((litres, i) => i > 0 && litres <= (volumes[i - 1] ?? 0)))
    throw new InputError(`${slug}: a bag's expanded sides go smallest first, each larger than the bag itself`);
  const largest = builds[0]?.expandsTo?.litres;
  if (sets.has("expanded") && levels.some((level) => level === "Expanded" || Number.parseFloat(level) === largest))
    throw new InputError(`${slug}: the side of the bag at the size it expands to is already drawn with its full set`);
  const grown = builds.some((b) => b.expandsTo?.size);
  if (grown !== sets.has("expanded"))
    throw new InputError(`${slug}: an expanded size and the drawings of it must be given together`);
  // The airline check takes one choice from the page: the version, or the size of a bag with one version.
  if (grown && builds.length > 1) throw new InputError(`${slug}: an expanded size is for a bag with one version`);
  const views = (expanded: true | undefined) =>
    shown.flatMap((d) => (d.expanded === expanded && !d.state ? [d.view] : [])).sort();
  if (grown && views(true).join() !== views(undefined).join())
    throw new InputError(`${slug}: the expanded bag needs the same views as the bag at its smaller size`);
  // The two sizes now have the same views, so one of them is enough to check.
  const missing = grown && EXPANDED_VIEWS.find((view) => !views(true).includes(view));
  if (missing) throw new InputError(`${slug}: a bag drawn at two sizes needs its ${missing} view at both`);
  return shown;
}

/**
 * The model's collaborator (`model.collab`) by its name in `data/brands.yaml`, as a field to spread in: nothing when it
 * names none. Stops when the collaborator is not on file or is the model's own brand.
 */
function collabOf(
  { path, data }: { path: string; data: ModelFile },
  brands: z.infer<typeof brandsFile>,
): { collab?: string } {
  const id = data.model.collab;
  if (id === undefined) return {};
  if (id === data.model.brand) throw new InputError(`${path}: model.collab: names the model's own brand`);
  const brand = entryOf(brands, id);
  if (!brand) throw new InputError(`${path}: model.collab: not in ${BRANDS_PATH}`);
  return { collab: brand.name };
}

/**
 * The full public export from the text of `data/` (see `PublicInput`). `onWithheld` hears of each ownership sentence
 * left out, and `onDeclared` of every bag's drawings as its record has them, before any is left out. Fails on the first
 * problem, naming the file and field.
 */
export function publicExportFrom(
  input: PublicInput,
  onWithheld: (w: Withheld) => void = () => {},
  onDeclared: (declared: DrawingInputs["declared"]) => void = () => {},
): PublicCatalogue {
  const read = readYamlOnce();
  const base = exportFrom(input, read);
  const caps = exportCaps.safeParse(base);
  if (!caps.success) throw new InputError(`catalogue export: ${issues(caps.error, exportCaps)}`);
  const listed = base.listing.flatMap((m) => m.builds);
  if (listed.length > MAX_LISTED_BUILDS) {
    throw new InputError(`catalogue export: listing: more than ${MAX_LISTED_BUILDS} builds listed`);
  }
  const brands = parseFile(brandsFile, BRANDS_PATH, input.brands, read);
  const materials = parseFile(materialsFile, MATERIALS_PATH, input.materials, read);
  const sources = parseFile(sourcesFile, SOURCES_PATH, input.sources);
  const section = parseFile(sectionFile, SECTION_PATH, input.section, read);
  const rates = parseFile(exchangeRatesSchema, "data/exchange-rates.yaml", input.rates ?? "{}");
  const ctx = new Context(sources, rates, onWithheld);

  const scope = ctx.text(section.scope_note, SECTION_PATH, "scope_note");
  if (scope === null) throw new InputError(`${SECTION_PATH}: scope_note: nothing is left once ownership is left out`);
  // The selection rule, the approach note and the exclusions stay in data/ as the section's record; no page reads
  // them, so they are not exported (site audit 0.16).
  const intro = { scope };

  const files = new Map<string, { path: string; data: ModelFile }>();
  for (const { path, text } of input.models) {
    const data = parseFile(modelFile, path, text, read);
    uniqueBuildIds(path, data.variants);
    files.set(data.model.id, { path, data });
    for (const page of data.variants.flatMap(variantPages)) ctx.versionPages.add(page);
  }
  onDeclared(
    [...files.values()].map(({ data: { model } }) => ({
      slug: model.id,
      drawings: (model.drawings ?? []).map(({ view, file, version, expanded, state }) => ({
        view,
        file,
        ...(version && { version }),
        ...(expanded && { expanded }),
        ...(state && { state }),
      })),
    })),
  );

  const slugs = new Set<string>();
  for (const bag of base.models.flatMap((m) => m.builds)) {
    if (slugs.has(bag.slug)) throw new InputError(`catalogue export: build ${bag.slug} appears in two models`);
    slugs.add(bag.slug);
  }
  const models = base.models.map((m) => {
    const file = files.get(m.slug);
    if (!file) throw new InputError(`catalogue export: model ${m.slug} has no file`);
    const model = { ...m, ...collabOf(file, brands) };
    const makers = [m.brand, ...(model.collab ? [model.collab] : [])];
    const builds = m.builds.map((bag) => buildOf(ctx, file, bag, materials, makers));
    return modelOf(ctx, brands, file, model, builds, input.drawings);
  });
  const bySlug = new Map(models.map((m) => [m.slug, m]));
  const listedSlugs = new Set(listed.map((b) => b.slug));
  const listing = base.listing.map((m) => {
    const model = bySlug.get(m.slug) as PublicModel;
    const makerSays = model.makerSays.flatMap((line) => {
      const appliesTo = line.appliesTo.filter((id) => listedSlugs.has(id));
      return appliesTo.length ? [{ ...line, appliesTo }] : [];
    });
    const builds = model.builds.filter((b) => listedSlugs.has(b.slug));
    const project = (lines: PublicClaim[]) =>
      lines.flatMap((line) => {
        if (!line.appliesTo) return [line];
        const { appliesTo, ...shared } = line;
        const selected = appliesTo.filter((id) => listedSlugs.has(id));
        if (!selected.length) return [];
        return selected.length === builds.length ? [shared] : [{ ...shared, appliesTo: selected }];
      });
    const claims = {
      for: project(model.claims.for),
      against: project(model.claims.against),
      notes: project(model.claims.notes),
    };
    return { ...model, claims, makerSays, builds };
  });

  const ranges = new Map<string, { currency: string; min: number; max: number }>();
  for (const build of listing.flatMap((m) => m.builds)) {
    if (!build.listPrice) continue;
    const { amount, currency } = build.listPrice;
    const range = ranges.get(currency) ?? { currency, min: amount, max: amount };
    ranges.set(currency, { currency, min: Math.min(range.min, amount), max: Math.max(range.max, amount) });
  }
  const sectionOut = {
    id: section.id,
    title: section.title,
    updated: section.revision.date,
    revision: section.revision.letter,
    intro,
    priceRanges: [...ranges.values()].sort((a, b) => byCodeUnit(a.currency, b.currency)),
  };
  const checkedSection = sectionSchema.safeParse(sectionOut);
  if (!checkedSection.success) throw new InputError(`${SECTION_PATH}: ${issues(checkedSection.error, sectionSchema)}`);
  assertPublicText(checkedSection.data, SECTION_PATH);

  const byName = (a: SourceRef, b: SourceRef) => byCodeUnit(a.name, b.name) || byCodeUnit(a.url, b.url);
  const cited = [...ctx.cited.values()];
  // Only the makers of exported models, a brand on file ahead of its bag left out. A collaborator named on a model
  // (`collab`: Carryology, on the EDX) is a maker of it, listed with the rest. Picked by id, the one a model credits:
  // an unused entry that shares a maker's name stays out.
  const credited = new Set(
    base.models.flatMap((m) => {
      const { brand, collab } = (files.get(m.slug) as { data: ModelFile }).data.model;
      return collab === undefined ? [brand] : [brand, collab];
    }),
  );
  const makers = Object.entries(brands)
    .filter(([id]) => credited.has(id))
    .map(([id, brand]) => {
      return { name: brand.name, url: makerSite(id, brand.site) };
    });
  const references = {
    makers: makers.sort((a, b) => byCodeUnit(a.name, b.name) || byCodeUnit(a.url, b.url)),
    reviews: cited
      .filter((s) => s.kind !== "launch-coverage")
      .map(referenceOf)
      .sort(byName),
    launchCoverage: cited
      .filter((s) => s.kind === "launch-coverage")
      .map(referenceOf)
      .sort(byName),
  };
  const checkedReferences = referencesSchema.safeParse(references);
  if (!checkedReferences.success)
    throw new InputError(`catalogue export: references: ${issues(checkedReferences.error, referencesSchema)}`);
  assertPublicText(checkedReferences.data, "catalogue export: references");

  const catalogue = publicCatalogueSchema.safeParse({
    section: checkedSection.data,
    models,
    listing,
    references: checkedReferences.data,
  });
  // Reported as every other check is: field and issue code, never Zod's message (35 r9).
  if (!catalogue.success) throw new InputError(`catalogue export: ${issues(catalogue.error, publicCatalogueSchema)}`);
  for (const build of [...catalogue.data.models, ...catalogue.data.listing].flatMap((m) => m.builds))
    checkEstimate(build);
  return catalogue.data;
}

/** Throws when a build marked as our estimate has no volume, credits it to a source or gives a figure worked out from it. */
export function checkEstimate(build: PublicBuild): void {
  if (!build.capacityEstimated) return;
  if (build.capacityLitres === null || build.capacitySource || build.gramsPerLitre !== null || build.rank)
    throw new InputError(
      `catalogue export: build ${build.slug}: capacityEstimated: needs a volume, and no source, weight per litre or rank`,
    );
}

/** A drawing set's folder name; anything else under `drawings/` is local reference material (35 r12, P3). */
const DRAWING_SET = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** The local reference folders under `drawings/` whose names look like a set's (AGENTS.md: never committed). */
const REFERENCE_FOLDERS: ReadonlySet<string> = new Set(["gemini-inputs", "svg-inputs"]);

/** Beside a set's drawings: what a person measured in them. */
const MEASURES = "measures.json";

/**
 * The drawing files on disk under `root/drawings/<set>/sketch/`, listed through the guarded reader (35 r9), and what each
 * set's `measures.json` holds, checked, with the real paths of those read. A link directly in `drawings/` stops the
 * export; folders whose names are not a set's (hidden ones, and the local `raw source images/`, `gemini-inputs/` and
 * `svg-inputs/`) are never opened.
 */
function drawingsOnDisk(root: string) {
  const found = new Set<string>();
  const measures: Record<string, DrawingMeasures> = {};
  const drawings = inputReader(root, "drawings");
  for (const set of drawings.list("")) {
    if (set.kind !== "dir" || !DRAWING_SET.test(set.name) || REFERENCE_FOLDERS.has(set.name)) continue;
    const sketch = drawings.list(set.name).find((entry) => entry.name === "sketch");
    if (sketch?.kind !== "dir") continue;
    for (const { name, kind } of drawings.list(`${set.name}/sketch`)) {
      const path = `${set.name}/sketch/${name}`;
      if (kind === "file" && name.endsWith(".svg")) found.add(`drawings/${path}`);
      if (name === MEASURES)
        measures[set.name] = parseFile(drawingMeasuresSchema, `drawings/${path}`, drawings.read(path));
    }
  }
  return { found, measures, read: drawings.files };
}

/**
 * Reads `root/data` (and the drawing files under `root/drawings`) into the full public export, every file through
 * the guarded reader (35 r9). `files`, when given, receives the real path of every data file read, for the build
 * graph, and `drawn` what the site build needs of the drawings.
 */
export function readPublicExport(
  root: string,
  onWithheld?: (w: Withheld) => void,
  files?: (paths: readonly string[]) => void,
  drawn?: (inputs: DrawingInputs) => void,
): PublicCatalogue {
  const data = dataReader(root);
  const { found, measures, read } = drawingsOnDisk(root);
  const input = {
    ...readInput(root, data),
    section: data.read(SECTION_PATH.slice("data/".length)),
    sources: data.read(SOURCES_PATH.slice("data/".length)),
    ...(data.list("").some((entry) => entry.name === "exchange-rates.yaml") && {
      rates: data.read("exchange-rates.yaml"),
    }),
    drawings: found,
  };
  files?.(data.files);
  return publicExportFrom(input, onWithheld, (declared) => drawn?.({ declared, measures, files: read }));
}
