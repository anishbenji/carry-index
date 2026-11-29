import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Bag, PublicBuild, PublicCatalogue, PublicClaim, PublicModel, ReferenceRef, SourceRef } from "@cj/schema";
import { publicCatalogueSchema } from "@cj/schema";
import { parse } from "yaml";
import { z } from "zod";
import type { CatalogueInput } from "./catalogue.ts";
import { byCodeUnit, exportFrom, readInput, SECTION_PATH } from "./catalogue.ts";

/*
 * The full public catalogue export (`publicCatalogueSchema`): the listing and bag pages' content, from `data/` only.
 * `exportFrom` still decides which builds exist and which the section lists; this module adds each build's and
 * model's public facts, the section's text, the reference lists and the derived values, then checks every model,
 * build and the section against the strict schema, naming the file on the first failure.
 *
 * The stripping shapes below read only the keys the export is made from. Everything else in the files (migration
 * notes, legacy lines, wording and evidence notes, review disclosures, photos, the owner's notes, sellers, affiliate
 * links) is never read. Lines and maker statements are exported only when `status: approved`.
 */

const BRANDS_PATH = "data/brands.yaml";
const MATERIALS_PATH = "data/materials.yaml";
const SOURCES_PATH = "data/sources.yaml";

const brandsFile = z.record(z.string(), z.object({ name: z.string().min(1), site: z.string().min(1) }));
const materialsFile = z.record(z.string(), z.object({ name: z.string().min(1), family: z.string().min(1).optional() }));
const sourcesFile = z.record(
  z.string(),
  z.object({
    url: z.string().optional(),
    kind: z.string().min(1),
    publisher: z.string().min(1),
    title: z.string().min(1).nullable().optional(),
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
const unitFrom = z.object({ metric: z.object({ from: z.enum(["maker", "converted"]) }) }).optional();
const variantShape = z.object({
  id: z.string(),
  name: z.string(),
  record: z.string().optional(),
  link: z.object({ url: z.string() }).nullable().optional(),
  price: z.object({ amount: z.number().positive(), currency: z.string() }).nullable().optional(),
  dims_cm: z
    .object({ h: z.number().positive(), w: z.number().positive(), d: z.number().positive() })
    .nullable()
    .optional(),
  fabric: z.object({ shell: z.array(z.string()), shell_as_written: z.string().min(1).optional() }).optional(),
  opening: z.string().min(1).nullable().optional(),
  laptop: z.object({ max_in: z.number().positive() }).nullable().optional(),
  made_in: z.string().min(1).nullable().optional(),
  checks: z.array(z.object({ date: z.iso.date(), source: z.string().min(1), fields: z.array(z.string()) })).optional(),
  units: z.object({ weight: unitFrom, dims: unitFrom }).optional(),
  weight_g: z.number().nullable().optional(),
});
type Variant = z.infer<typeof variantShape>;
const lineShape = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  sources: z.array(z.string().min(1)).min(1),
  status: z.string().min(1),
});
const modelFile = z.object({
  model: z.object({
    id: z.string(),
    build_class: z.enum(["structured", "ultralight", "packable"]),
    drawings: z.array(z.object({ file: z.string(), view: z.string(), permission: z.string() })).optional(),
    sourcing: z.string().min(1).optional(),
  }),
  variants: z.array(variantShape).min(1),
  claims: z
    .array(
      lineShape.extend({
        kind: z.enum(["pro", "con", "note"]),
        support: z.string().min(1),
        from_build: z.object({ label: z.string().min(1).optional() }).optional(),
      }),
    )
    .optional(),
  features: z.array(lineShape.extend({ applies_to: z.array(z.string().min(1)).min(1) })).optional(),
});
type ModelFile = z.infer<typeof modelFile>;
type Sources = z.infer<typeof sourcesFile>;

const modelSchema = publicCatalogueSchema.shape.models.element;
const buildSchema = modelSchema.shape.builds.element;
const sectionSchema = publicCatalogueSchema.shape.section;
const referencesSchema = publicCatalogueSchema.shape.references;
const httpsUrl = referencesSchema.shape.makers.element.shape.url;
const referenceKind = referencesSchema.shape.reviews.element.shape.kind;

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
  /** The drawing files that exist (`drawings/<set>/sketch/<name>.svg`); a declared drawing not here is left out. */
  drawings: ReadonlySet<string>;
}

/** Zod's issues as `field.path: message`, joined, so a failure names the field. */
function issues(error: z.ZodError): string {
  return error.issues.map((issue) => `${issue.path.join(".") || "(top)"}: ${issue.message}`).join("; ");
}

function parseFile<T extends z.ZodType>(schema: T, path: string, text: string): z.infer<T> {
  let doc: unknown;
  try {
    doc = parse(text);
  } catch (error) {
    throw new Error(`${path}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
  const result = schema.safeParse(doc);
  if (!result.success) throw new Error(`${path}: ${issues(result.error)}`);
  return result.data;
}

/**
 * Sentences about what the owner owns, bought, paid or carries: never public (privacy wall). Matched after the
 * typographic apostrophes are folded to `'`. Two editorial phrases the data uses are not ownership and are let
 * through: "my call" (the section's fabric decisions) and "my own review(s)" (the owner's future reviews). Any other
 * "my <word>" is taken as an owned thing ("same on my EDX Ultra"); a false hit is reported, never silent.
 */
const OWNERSHIP: readonly RegExp[] = [
  /\bI\s+(?:now\s+)?own\b/i,
  /\bI(?:'ve|'d|\s+have|\s+had)?\s+(?:owned|bought|purchased|paid)\b/i,
  /\bwe(?:'ve|\s+have)?\s+(?:own|owned|bought|purchased|paid)\b/i,
  /\bmine\b/i,
  /\bI(?:'ve|\s+have)?\s+(?:carry|carried|use|used|wear|wore|worn)\b/i,
  /\bmy\s+(?!(?:call|own\s+reviews?)\b)\w/i,
];
/** U+2018, U+2019 and U+02BC read as a plain apostrophe. */
const foldApostrophes = (text: string): string => text.replace(/[\u2018\u2019\u02BC]/g, "'");
const mentionsOwnership = (text: string): boolean => {
  const folded = foldApostrophes(text);
  return OWNERSHIP.some((pattern) => pattern.test(folded));
};

/**
 * The text without its sentences (or `;` clauses) about what the owner owns; null when nothing is left. A sentence
 * ends at `.`, `!` or `?` followed by white space.
 */
export function withoutOwnership(text: string): string | null {
  const parts = text.split(/((?<=[.!?])\s+|;\s+)/);
  const kept: string[] = [];
  for (let i = 0; i < parts.length; i += 2) {
    const segment = parts[i] ?? "";
    if (mentionsOwnership(segment)) continue;
    kept.push(kept.length === 0 ? segment : `${parts[i - 1] ?? " "}${segment}`);
  }
  const out = kept.join("").trim();
  return out === "" ? null : out;
}

/** The internal name, in any spacing, and an email address: neither may appear in exported text. */
const INTERNAL_NAME = /carry[\s_-]*index/i;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/;

/**
 * Stops the export when any exported string names the internal name or holds an email address, or when the site's
 * own text speaks of ownership. Each string leaf is read on its own, so a newline or tab between two words cannot
 * hide them. A cited page's `name` and `title` are a third party's words ("Why I stopped carrying my old bag"), so
 * the ownership phrases are not applied to them; the other two checks are.
 */
function assertPublicText(value: unknown, where: string): void {
  const visit = (node: unknown, path: string, thirdParty: boolean): void => {
    if (typeof node === "string") {
      if (INTERNAL_NAME.test(node)) throw new Error(`${where}: ${path}: exported text names the internal project name`);
      if (EMAIL.test(node)) throw new Error(`${where}: ${path}: exported text holds an email address`);
      if (!thirdParty && mentionsOwnership(node)) {
        throw new Error(`${where}: ${path}: exported text speaks of what the owner owns`);
      }
      return;
    }
    if (Array.isArray(node)) {
      for (const [i, item] of node.entries()) visit(item, `${path}.${i}`, false);
      return;
    }
    if (typeof node !== "object" || node === null) return;
    const isSource = "url" in node && "name" in node;
    for (const [key, inner] of Object.entries(node)) {
      visit(inner, path === "" ? key : `${path}.${key}`, isSource && (key === "name" || key === "title"));
    }
  };
  visit(value, "", false);
}

/** Weight over capacity, rounded to one decimal. */
export function gramsPerLitre(weightGrams: number, capacityLitres: number): number {
  return Math.round((weightGrams / capacityLitres) * 10) / 10;
}

type Rank = NonNullable<PublicBuild["rank"]>["weight"];

function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const suffix = teen ? "th" : (({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th");
  return `${n}${suffix}`;
}

function rankOf(values: readonly number[], value: number, words: { low: string; high: string }): Rank {
  const of = values.length;
  const position = 1 + values.filter((v) => v < value).length;
  const tie = values.filter((v) => v === value).length > 1;
  const highest = !values.some((v) => v > value);
  if (of === 1) return { position, of, line: "The only build listed" };
  const phrase = position === 1 ? words.low : highest ? words.high : `${ordinal(position)} ${words.low}`;
  const said = tie ? `joint ${phrase}` : phrase;
  return { position, of, line: `${said.charAt(0).toUpperCase()}${said.slice(1)} of the ${of} builds listed` };
}

/**
 * Each build's place among `builds` by weight (lightest first) and by grams per litre (lowest first), with a line
 * such as "Heaviest of the 18 builds listed". Builds with the same figure share a place and are "joint".
 */
export function rankBuilds(
  builds: readonly { slug: string; weightGrams: number; gramsPerLitre: number }[],
): Map<string, { weight: Rank; gramsPerLitre: Rank }> {
  const weights = builds.map((b) => b.weightGrams);
  const perLitre = builds.map((b) => b.gramsPerLitre);
  return new Map(
    builds.map((b) => [
      b.slug,
      {
        weight: rankOf(weights, b.weightGrams, { low: "lightest", high: "heaviest" }),
        gramsPerLitre: rankOf(perLitre, b.gramsPerLitre, {
          low: "lowest weight per litre",
          high: "highest weight per litre",
        }),
      },
    ]),
  );
}

/** A whole number of millimetres from centimetres, or an error naming the field when it is not one. */
function millimetres(cm: number, where: string): number {
  const mm = cm * 10;
  if (Math.abs(mm - Math.round(mm)) > 1e-6) throw new Error(`${where} ${cm} is not a whole number of millimetres`);
  return Math.round(mm);
}

class Context {
  readonly cited = new Map<string, ReferenceRef>();
  constructor(
    readonly sources: Sources,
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
    const source = this.sources[id];
    if (!source) throw new Error(`${where}: source ${id} is not in ${SOURCES_PATH}`);
    if (source.kind === "own") throw new Error(`${where}: source ${id} is the owner's own bag, never cited publicly`);
    const url = httpsUrl.safeParse(source.url);
    if (!url.success) throw new Error(`${SOURCES_PATH}: ${id}.url: ${issues(url.error)}`);
    const kind = referenceKind.safeParse(source.kind);
    if (!kind.success) throw new Error(`${SOURCES_PATH}: ${id}.kind: ${issues(kind.error)}`);
    return { name: source.publisher, title: source.title ?? null, url: url.data, kind: kind.data };
  }

  /**
   * The latest-dated check covering `field` whose source is not the owner's own bag, with its source; on the same
   * date the later entry in the file wins, as the newer reading.
   */
  checkFor(variant: Variant, field: string, where: string): { date: string; ref: SourceRef } | undefined {
    let latest: { date: string; source: string } | undefined;
    for (const check of variant.checks ?? []) {
      if (!check.fields.includes(field) || this.sources[check.source]?.kind === "own") continue;
      if (latest === undefined || check.date >= latest.date) latest = check;
    }
    return latest && { date: latest.date, ref: this.ref(latest.source, where) };
  }
}

const publicRef = ({ name, title, url }: SourceRef): SourceRef => ({ name, title, url });
const referenceOf = ({ name, title, url, kind }: ReferenceRef): ReferenceRef => ({ name, title, url, kind });

function buildOf(
  ctx: Context,
  file: { path: string; data: ModelFile },
  bag: Bag,
  materials: z.infer<typeof materialsFile>,
  rank: PublicBuild["rank"],
): PublicBuild {
  const variant = file.data.variants.find((v) => v.id === bag.slug);
  if (!variant) throw new Error(`${file.path}: build ${bag.slug} is missing`);
  const where = `${file.path}: build ${variant.id}`;
  for (const check of variant.checks ?? []) {
    if (!ctx.sources[check.source]) throw new Error(`${where}: check source ${check.source} is not in ${SOURCES_PATH}`);
  }
  const price = variant.price ?? undefined;
  if (price && Math.abs(price.amount * 100 - Math.round(price.amount * 100)) > 1e-6) {
    throw new Error(`${where}: price.amount ${price.amount} has more than two decimals`);
  }
  const dims = variant.dims_cm ?? undefined;
  const spec = ctx.checkFor(variant, "weight_g", where);
  const made = variant.made_in ? ctx.checkFor(variant, "made_in", where) : undefined;
  if (variant.made_in && !made) {
    ctx.withheld({ file: file.path, field: `variants[${variant.id}].made_in`, reason: "no-source" });
  }
  const build: PublicBuild = {
    ...bag,
    productUrl: variant.link?.url ?? null,
    listPrice: price ? { amount: price.amount, currency: price.currency } : null,
    dimensionsMm: dims
      ? {
          height: millimetres(dims.h, `${where}: dims_cm.h`),
          width: millimetres(dims.w, `${where}: dims_cm.w`),
          depth: millimetres(dims.d, `${where}: dims_cm.d`),
        }
      : null,
    fabricAsNamed: ctx.text(
      variant.fabric?.shell_as_written,
      file.path,
      `variants[${variant.id}].fabric.shell_as_written`,
    ),
    shellFabrics: (variant.fabric?.shell ?? []).map((id) => {
      const material = materials[id];
      if (!material?.family) throw new Error(`${where}: material ${id} has no family in ${MATERIALS_PATH}`);
      return { style: material.name, family: material.family };
    }),
    opening: ctx.text(variant.opening ?? undefined, file.path, `variants[${variant.id}].opening`),
    laptopInches: variant.laptop?.max_in ?? null,
    madeIn: variant.made_in && made ? { country: variant.made_in, source: publicRef(made.ref) } : null,
    specSource: spec ? { name: spec.ref.name, url: spec.ref.url, checked: spec.date } : null,
    converted: {
      weight: variant.units?.weight?.metric.from === "converted",
      dimensions: variant.units?.dims?.metric.from === "converted",
    },
    gramsPerLitre: gramsPerLitre(bag.weightGrams, bag.capacityLitres),
    rank,
    otherBuilds: file.data.variants
      .filter((other) => other.id !== variant.id && typeof other.weight_g === "number")
      .map((other) => ({
        slug: other.id,
        name: other.name,
        weightGrams: other.weight_g as number,
        differenceGrams: bag.weightGrams - (other.weight_g as number),
        comparisonOnly: other.record === "comparison",
      })),
  };
  const result = buildSchema.safeParse(build);
  if (!result.success) throw new Error(`${where}: ${issues(result.error)}`);
  return result.data;
}

function modelOf(
  ctx: Context,
  file: { path: string; data: ModelFile },
  base: { slug: string; name: string; brand: string },
  builds: PublicBuild[],
  drawingFiles: ReadonlySet<string>,
): PublicModel {
  const { path, data } = file;
  const sourcing = ctx.text(data.model.sourcing, path, "model.sourcing");
  const claims: PublicModel["claims"] = { for: [], against: [], notes: [] };
  const group = { pro: claims.for, con: claims.against, note: claims.notes } as const;
  for (const line of data.claims ?? []) {
    if (line.status !== "approved") continue;
    const where = `${path}: claim ${line.id}`;
    const sources = [...new Set(line.sources)].map((id) => ctx.ref(id, where));
    const text = ctx.text(line.text, path, `claims[${line.id}].text`);
    const support = ctx.text(line.support, path, `claims[${line.id}].support`);
    if (text === null || support === null) continue;
    for (const source of sources) ctx.cited.set(source.url, source);
    const claim: PublicClaim = {
      text,
      support,
      buildNote: ctx.text(line.from_build?.label, path, `claims[${line.id}].from_build.label`),
      sources: sources.map(publicRef),
    };
    group[line.kind].push(claim);
  }
  const makerSays: PublicModel["makerSays"] = [];
  for (const feature of data.features ?? []) {
    if (feature.status !== "approved") continue;
    const where = `${path}: maker statement ${feature.id}`;
    // A statement is shown once for the whole model, so it must hold for every build the model exports.
    const uncovered = builds.filter((b) => !feature.applies_to.includes(b.slug)).map((b) => b.slug);
    if (uncovered.length > 0) throw new Error(`${where}: applies_to does not cover build ${uncovered.join(", ")}`);
    const sources = [...new Set(feature.sources)].map((id) => ctx.ref(id, where));
    const text = ctx.text(feature.text, path, `features[${feature.id}].text`);
    if (text === null) continue;
    for (const source of sources) if (source.kind === "launch-coverage") ctx.cited.set(source.url, source);
    makerSays.push({ text, sources: sources.map(publicRef) });
  }
  const views = new Set<string>();
  const drawings = (data.model.drawings ?? [])
    .filter((d) => d.permission === "own" && drawingFiles.has(d.file) && !views.has(d.view) && views.add(d.view))
    .map((d) => ({ view: d.view, file: d.file }));
  const model = {
    ...base,
    buildClass: data.model.build_class,
    drawings,
    sourcing,
    claims: { for: claims.for, against: claims.against, notes: claims.notes },
    makerSays,
    builds,
  };
  const result = modelSchema.safeParse(model);
  if (!result.success) throw new Error(`${path}: ${issues(result.error)}`);
  assertPublicText(result.data, path);
  return result.data;
}

/**
 * The full public export from the text of `data/` (see `PublicInput`). `onWithheld` hears of each ownership sentence
 * left out. Fails on the first problem, naming the file and field.
 */
export function publicExportFrom(input: PublicInput, onWithheld: (w: Withheld) => void = () => {}): PublicCatalogue {
  const base = exportFrom(input);
  const brands = parseFile(brandsFile, BRANDS_PATH, input.brands);
  const materials = parseFile(materialsFile, MATERIALS_PATH, input.materials);
  const sources = parseFile(sourcesFile, SOURCES_PATH, input.sources);
  const section = parseFile(sectionFile, SECTION_PATH, input.section);
  const ctx = new Context(sources, onWithheld);

  const scope = ctx.text(section.scope_note, SECTION_PATH, "scope_note");
  if (scope === null) throw new Error(`${SECTION_PATH}: scope_note: nothing is left once ownership is left out`);
  const intro = {
    scope,
    tests: (section.rule.tests ?? []).flatMap((t, i) => ctx.text(t, SECTION_PATH, `rule.tests[${i}]`) ?? []),
    disqualifier: ctx.text(section.rule.disqualifier, SECTION_PATH, "rule.disqualifier"),
    approach: ctx.text(section.approach_note, SECTION_PATH, "approach_note"),
  };
  const leftOut = (section.exclusions ?? []).flatMap((e, i) => {
    const reason = ctx.text(e.reason, SECTION_PATH, `exclusions[${i}].reason`);
    return reason === null ? [] : [{ name: e.name, reason }];
  });

  const files = new Map<string, { path: string; data: ModelFile }>();
  for (const { path, text } of input.models) {
    const data = parseFile(modelFile, path, text);
    files.set(data.model.id, { path, data });
  }

  const listed = base.listing.flatMap((m) => m.builds);
  const slugs = new Set<string>();
  for (const bag of base.models.flatMap((m) => m.builds)) {
    if (slugs.has(bag.slug)) throw new Error(`catalogue export: build ${bag.slug} appears in two models`);
    slugs.add(bag.slug);
  }
  const ranks = rankBuilds(
    listed.map((b) => ({ ...b, gramsPerLitre: gramsPerLitre(b.weightGrams, b.capacityLitres) })),
  );

  const models = base.models.map((m) => {
    const file = files.get(m.slug);
    if (!file) throw new Error(`catalogue export: model ${m.slug} has no file`);
    const builds = m.builds.map((bag) => buildOf(ctx, file, bag, materials, ranks.get(bag.slug) ?? null));
    return modelOf(ctx, file, m, builds, input.drawings);
  });
  const bySlug = new Map(models.map((m) => [m.slug, m]));
  const listedSlugs = new Set(listed.map((b) => b.slug));
  const listing = base.listing.map((m) => {
    const model = bySlug.get(m.slug) as PublicModel;
    return { ...model, builds: model.builds.filter((b) => listedSlugs.has(b.slug)) };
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
    leftOut,
    priceRanges: [...ranges.values()].sort((a, b) => byCodeUnit(a.currency, b.currency)),
  };
  const checkedSection = sectionSchema.safeParse(sectionOut);
  if (!checkedSection.success) throw new Error(`${SECTION_PATH}: ${issues(checkedSection.error)}`);
  assertPublicText(checkedSection.data, SECTION_PATH);

  const byName = (a: SourceRef, b: SourceRef) => byCodeUnit(a.name, b.name) || byCodeUnit(a.url, b.url);
  const cited = [...ctx.cited.values()];
  const makers = Object.entries(brands).map(([id, brand]) => {
    const url = httpsUrl.safeParse(brand.site);
    if (!url.success) throw new Error(`${BRANDS_PATH}: ${id}.site: ${issues(url.error)}`);
    return { name: brand.name, url: url.data };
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
  if (!checkedReferences.success) throw new Error(`catalogue export: references: ${issues(checkedReferences.error)}`);
  assertPublicText(checkedReferences.data, "catalogue export: references");

  return publicCatalogueSchema.parse({
    section: checkedSection.data,
    models,
    listing,
    references: checkedReferences.data,
  });
}

/** The drawing files on disk under `root/drawings/<set>/sketch/`. */
function drawingFiles(root: string): Set<string> {
  const found = new Set<string>();
  const dir = join(root, "drawings");
  for (const set of readdirSync(dir, { withFileTypes: true })) {
    if (!set.isDirectory()) continue;
    let names: string[];
    try {
      names = readdirSync(join(dir, set.name, "sketch"));
    } catch {
      continue;
    }
    for (const name of names) if (name.endsWith(".svg")) found.add(`drawings/${set.name}/sketch/${name}`);
  }
  return found;
}

/** Reads `root/data` (and the drawing files under `root/drawings`) into the full public export. */
export function readPublicExport(root: string, onWithheld?: (w: Withheld) => void): PublicCatalogue {
  const read = (path: string) => readFileSync(join(root, path), "utf8");
  return publicExportFrom(
    {
      ...readInput(root),
      section: read(SECTION_PATH),
      sources: read(SOURCES_PATH),
      drawings: drawingFiles(root),
    },
    onWithheld,
  );
}
