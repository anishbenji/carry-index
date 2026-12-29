import type { Bag, CatalogueExport, CatalogueModel, Fabric } from "@cj/schema";
import { bagSchema, FABRICS, publicCatalogueSchema } from "@cj/schema";
import { z } from "zod";
import { inputReader } from "../../deploy/src/repo-read.ts";
import { BAG_TYPES, NO_CARRY_TYPES } from "../../schema/src/bag-types.ts";
import { entryOf, InputError, idSchema, keyByLength, readYaml, zodProblems } from "./input-errors.ts";
import type { Photo } from "./photos.ts";
import { brandIdSchema, photosOf } from "./photos.ts";

// The source files hold far more (sources, claims, prices, photos, notes); these stripping shapes read only the
// keys a `Bag` is made from, plus a model's classification and what else decides the section listing (a material's
// section decision, the section's rule). They are local on purpose: the public surface stays `bagSchema`, which every
// build is checked against before it leaves this module.
const namesFile = z.record(
  brandIdSchema,
  z.object({ name: z.string().min(1), image_permission: z.object({ status: z.string().optional() }).optional() }),
);
const materialsFile = z.record(
  idSchema,
  z.object({
    fibre: z.string().optional(),
    family: z.string().optional(),
    in_uhmwpe_section: z.object({ decision: z.string() }).optional(),
  }),
);
/**
 * The listing's rule (`data/sections/uhmwpe-backpacks.yaml`). The shell-material rule is matched as written, so a
 * changed rule stops the build until this code applies it, rather than being applied wrongly.
 */
const sectionFile = z.object({
  rule: z.object({
    category: z.string().min(1),
    shell_material: z.literal("in_uhmwpe_section.decision == in"),
  }),
});
/**
 * What `volume_l` says when the maker publishes no volume. Left out, or null, it stops the build: a forgotten figure is
 * never read as an unpublished one.
 */
export const NOT_STATED = "not_stated";
/** The forms `volume_l` can take. */
export const volumeShape = z.union([
  z.number(),
  z.literal(NOT_STATED),
  z.strictObject({ estimate: bagSchema.shape.capacityLitres.unwrap() }),
]);
type Volume = z.infer<typeof volumeShape>;
/** Our own estimate of a volume the maker does not publish. It is in the value, so a later check cannot drop the mark. */
export const isEstimate = (volume: Volume | null | undefined): volume is { estimate: number } =>
  typeof volume === "object" && volume !== null;
/** The litres `volume_l` holds: null where none is stated, undefined where the field was forgotten. */
const litresIn = (volume: Volume | null | undefined) => {
  if (volume === NOT_STATED) return null;
  return isEstimate(volume) ? volume.estimate : (volume ?? undefined);
};
export const SECTION_PATH = "data/sections/uhmwpe-backpacks.yaml";
/**
 * Why a model's type departs from its maker's wording, as `schema/carry-journal.schema.json` has it: one line of text
 * (no control character or line separator anywhere, a final newline included) that starts with a letter and has more
 * after a space. The last two refuse one word, and what a YAML reader may take for another type: `off`, a number, a date.
 */
// biome-ignore lint/suspicious/noControlCharactersInRegex: it looks for exactly these characters, to refuse them.
export const CATEGORY_REASON_PATTERN = /^(?![\s\S]*[\u0000-\u001f\u007f-\u009f\u2028\u2029])[A-Za-z].* [^ ]/;
const publicModel = publicCatalogueSchema.shape.models.element.shape;
/**
 * A model's own fields. Strict, unlike the shapes around it, so a misspelled or superseded key (`styles`, `sub_style`)
 * stops the build instead of dropping a value: it lists every key the JSON schema's `model` allows, those read
 * elsewhere or not at all as `unknown`.
 */
export const modelFields = z.strictObject({
  id: idSchema,
  brand: idSchema,
  label: z.string().min(1),
  category: publicModel.category,
  sub_styles: publicModel.subStyles,
  carry_modes: publicModel.carryModes,
  category_reason: z.string().regex(CATEGORY_REASON_PATTERN).optional(),
  legacy_id: z.unknown().optional(),
  collab: idSchema.optional(),
  family: z.unknown().optional(),
  use: z.unknown().optional(),
  build_class: z.unknown().optional(),
  drawings: z.unknown().optional(),
  photos: z.array(z.unknown()).max(100).optional(),
  reviews: z.unknown().optional(),
  sourcing: z.unknown().optional(),
  pitch: z.unknown().optional(),
});
const modelFile = z.object({
  model: modelFields,
  variants: z
    .array(
      z.object({
        id: idSchema,
        name: z.string(),
        record: z.enum(["full", "comparison"]).optional(),
        fabric: z
          .object({ shell: z.array(idSchema), listed_as: z.array(z.enum(FABRICS)).min(2).optional() })
          .optional(),
        volume_l: volumeShape.nullable().optional(),
        expands_to_l: bagSchema.shape.capacityLitres.unwrap().optional(),
        compresses_to_l: bagSchema.shape.capacityLitres.unwrap().optional(),
        weight_g: z.number().nullable().optional(),
      }),
    )
    .min(1),
});

/** Families read by name; anything with a UHMWPE fibre is `uhmwpe` first. */
const FAMILIES: Readonly<Record<string, Fabric>> = {
  ecopak: "ecopak",
  "x-pac": "x-pac",
  nylon: "nylon",
  polyester: "polyester",
  canvas: "canvas",
};

/** The listed fabric a material belongs to, from `data/materials.yaml`; throws, naming it, when there is none. */
export function fabricOf(id: string, material: { fibre?: string | undefined; family?: string | undefined }): Fabric {
  if (material.fibre?.toUpperCase() === "UHMWPE") return "uhmwpe";
  const fabric = FAMILIES[material.family?.toLowerCase() ?? ""];
  // The material's key in data/materials.yaml, by its length only (35 r14, P1).
  if (!fabric) throw new InputError(`material ${keyByLength(id)} maps to no listed fabric`);
  return fabric;
}

/** Parses and validates one file; a YAML syntax error or a schema failure throws, naming the file. */
function parseYaml<T extends z.ZodType>(schema: T, path: string, text: string, read = readYaml): z.infer<T> {
  const result = schema.safeParse(read(path, text));
  if (!result.success) throw new InputError(`${path}: ${zodProblems(result.error, schema)}`);
  return result.data;
}

/**
 * Throws, naming only the file, when two of its builds share an id, comparison rows included (35 r15, P2): the export
 * finds a build's full record by id among every row, so a comparison row's price and link could stand in for it.
 */
export function uniqueBuildIds(path: string, variants: readonly { id: string }[]): void {
  if (new Set(variants.map((variant) => variant.id)).size !== variants.length) {
    throw new InputError(`${path}: duplicate build id`);
  }
}

/**
 * The classification rules that span fields (ADR-0055, ADR-0057), checked here because the public schema may hold no custom
 * check: each sub-style belongs to the type, no sub-style or mode is repeated, and only some types may have no mode.
 */
function checkClassification(path: string, model: z.infer<typeof modelFields>): void {
  const { category, sub_styles: styles = [], carry_modes: modes } = model;
  const allowed: readonly string[] = BAG_TYPES[category];
  if (!styles.every((style) => allowed.includes(style))) {
    throw new InputError(`${path}: model.sub_styles: not a sub-style of the category`);
  }
  if (new Set(styles).size !== styles.length)
    throw new InputError(`${path}: model.sub_styles: a sub-style is repeated`);
  if (new Set(modes).size !== modes.length) throw new InputError(`${path}: model.carry_modes: a mode is repeated`);
  if (modes.length === 0 && !NO_CARRY_TYPES.includes(category)) {
    throw new InputError(`${path}: model.carry_modes: the category needs at least one mode`);
  }
}

export const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Builds the catalogue from the text of `data/brands.yaml`, `data/materials.yaml` and each model file. Builds marked
 * `record: comparison` are left out: the data keeps them only for comparison and lists them nowhere (README-data).
 * Fails on the first problem, naming the file and build. Models come sorted by maker, then name.
 */
export interface CatalogueInput {
  brands: string;
  materials: string;
  models: readonly { path: string; text: string }[];
}

/** A model with the builds the section lists (none when there is no section rule). */
interface Parsed {
  model: CatalogueModel;
  listed: Bag[];
  photos: Photo[];
}

export function catalogueFrom(input: CatalogueInput): CatalogueModel[] {
  return parseModels(input)
    .sort(byMaker)
    .map((parsed) => parsed.model);
}

/** Every photo file the models list, in the models' order. */
export function photosFrom(input: CatalogueInput): Photo[] {
  return parseModels(input).flatMap((parsed) => parsed.photos);
}

/**
 * The public catalogue export: every model with all its builds (the bag pages), and the section listing: the same
 * models with only the builds the section rule admits, a model with none left out (G2). A build is listed when its
 * model's category is the rule's and every one of its shell materials has `in_uhmwpe_section.decision: in`. `read`
 * lets a caller that parses the same files share the documents (`readYamlOnce`).
 */
export function exportFrom(input: CatalogueInput & { section: string }, read = readYaml): CatalogueExport {
  const { rule } = parseYaml(sectionFile, SECTION_PATH, input.section, read);
  const parsed = parseModels(input, rule, read).sort(byMaker);
  return {
    models: parsed.map((p) => p.model),
    listing: parsed.filter((p) => p.listed.length > 0).map((p) => ({ ...p.model, builds: p.listed })),
  };
}

function parseModels(input: CatalogueInput, rule?: { category: string }, read = readYaml): Parsed[] {
  const brands = parseYaml(namesFile, "data/brands.yaml", input.brands, read);
  const materials = parseYaml(materialsFile, "data/materials.yaml", input.materials, read);
  const seen = new Set<string>();
  return input.models.map(({ path, text }): Parsed => {
    const file = parseYaml(modelFile, path, text, read);
    checkClassification(path, file.model);
    uniqueBuildIds(path, file.variants);
    // Every row, comparison rows included: `tools/validate.py` refuses the same ones.
    for (const { id, volume_l: volume, expands_to_l: larger, compresses_to_l: smaller } of file.variants) {
      if (larger !== undefined && !(typeof volume === "number" && volume > 0 && larger > volume))
        throw new InputError(`${path}: build ${id}: expands_to_l must be larger than volume_l`);
      if (smaller !== undefined && !(typeof volume === "number" && smaller < volume))
        throw new InputError(`${path}: build ${id}: compresses_to_l must be smaller than volume_l`);
    }
    // One bag shows one range, which could not say which of its ends is the estimate.
    const volumes = file.variants.flatMap(({ volume_l: volume }) => volume ?? []);
    const estimates = volumes.filter(isEstimate);
    if (estimates.length > 0 && estimates.length < volumes.length)
      throw new InputError(`${path}: volume_l: estimate every version or none`);
    // The chart puts one estimate with the bag's name, whichever version is chosen.
    if (new Set(estimates.map(({ estimate }) => estimate)).size > 1)
      throw new InputError(`${path}: volume_l: every version needs the same estimate`);
    const { id: slug, label: name } = file.model;
    if (seen.has(slug)) throw new InputError(`${path}: model ${slug} appears twice`);
    seen.add(slug);
    const brand = entryOf(brands, file.model.brand)?.name;
    if (!brand) throw new InputError(`${path}: model.brand: not in data/brands.yaml`);
    const listed: Bag[] = [];
    const builds = file.variants
      .filter((variant) => variant.record !== "comparison")
      .map((variant) => {
        const fabrics = new Set(
          (variant.fabric?.shell ?? []).map((id) => {
            const material = entryOf(materials, id);
            if (!material)
              throw new InputError(`${path}: build ${variant.id}: fabric.shell: not in data/materials.yaml`);
            return fabricOf(id, material);
          }),
        );
        // Two fabrics are refused unless the build states them, so a wrong material id never lists it under a second one.
        const listedAs = variant.fabric?.listed_as;
        if (listedAs && (listedAs.length !== fabrics.size || [...fabrics].some((id) => !listedAs.includes(id)))) {
          throw new InputError(
            `${path}: build ${variant.id}: fabric.listed_as: does not name each fabric of its shell once`,
          );
        }
        if (!listedAs && fabrics.size > 1) {
          throw new InputError(`${path}: build ${variant.id}: fabric.shell: its materials map to more than one fabric`);
        }
        const [fabric, ...alsoFabrics] = listedAs ?? fabrics;
        const result = bagSchema.safeParse({
          slug: variant.id,
          name: variant.name,
          brand,
          weightGrams: variant.weight_g,
          capacityLitres: litresIn(variant.volume_l),
          fabric,
          ...(alsoFabrics.length > 0 && { alsoFabrics }),
        });
        if (!result.success)
          throw new InputError(`${path}: build ${variant.id}: ${zodProblems(result.error, bagSchema)}`);
        const shell = variant.fabric?.shell ?? [];
        const inSection =
          rule !== undefined &&
          file.model.category === rule.category &&
          shell.length > 0 &&
          shell.every((id) => entryOf(materials, id)?.in_uhmwpe_section?.decision === "in");
        if (inSection) listed.push(result.data);
        return result.data;
      });
    if (builds.length === 0) throw new InputError(`${path}: model ${slug} has no listed build`);
    return {
      model: { slug, name, brand, builds },
      listed,
      photos: photosOf(
        path,
        file.model,
        brands,
        file.variants.filter((v) => v.record !== "comparison").map((v) => ({ slug: v.id, name: v.name })),
      ),
    };
  });
}

const byMaker = (a: Parsed, b: Parsed): number =>
  byCodeUnit(a.model.brand, b.model.brand) || byCodeUnit(a.model.name, b.model.name);

/** Reads the public catalogue under `root/data`: the maker and fabric lists and every `data/bags/<maker>/*.yaml`. */
export function readCatalogue(root: string): CatalogueModel[] {
  return catalogueFrom(readInput(root));
}

/** Reads every photo file the bags list, in the order of their data files' paths. */
export function readPhotos(root: string): Photo[] {
  return photosFrom(readInput(root));
}

/** Reads the public catalogue and the section rule under `root/data` into the export the site build renders. */
export function readExport(root: string): CatalogueExport {
  return exportFrom({ ...readInput(root), section: dataReader(root).read(SECTION_PATH.slice("data/".length)) });
}

/**
 * The guarded reader for `root/data` (35 r9): regular files only, no link anywhere below the repository root, the
 * size capped. `readPublicExport` and the readers here take every `data/` file through it.
 */
export const dataReader = (root: string) => inputReader(root, "data");

/** A model file's or folder's name: lower case, so a path a message prints holds no other text (35 r10). */
const PLAIN_NAME = /^[a-z0-9][a-z0-9._-]{0,99}$/;

/**
 * The names of a folder's entries the catalogue reads (those `wanted` keeps), refusing any whose name is not plain, by
 * its length only. A hidden entry (`.DS_Store`, an editor's swap file) and anything `wanted` drops (a `README.md`, a
 * `x.yaml~` backup) are skipped before the name check, so they never stop an export (35 r11).
 */
function plainEntries(
  data: ReturnType<typeof dataReader>,
  folder: string,
  wanted: (entry: { name: string; kind: "file" | "dir" }) => boolean,
): string[] {
  return data
    .list(folder)
    .filter((entry) => !entry.name.startsWith(".") && wanted(entry))
    .map(({ name }) => {
      if (!PLAIN_NAME.test(name)) {
        throw new InputError(`data/${folder}/(a name of ${name.length} characters): not a plain file name`);
      }
      return name;
    });
}

export function readInput(root: string, data = dataReader(root)): CatalogueInput {
  const models = plainEntries(data, "bags", (entry) => entry.kind === "dir")
    .flatMap((dir) =>
      plainEntries(data, `bags/${dir}`, (entry) => entry.kind === "file" && entry.name.endsWith(".yaml")).map(
        (name) => `data/bags/${dir}/${name}`,
      ),
    )
    .sort(byCodeUnit)
    .map((path) => ({ path, text: data.read(path.slice("data/".length)) }));
  return { brands: data.read("brands.yaml"), materials: data.read("materials.yaml"), models };
}
