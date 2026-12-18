import { publicCatalogueSchema } from "@cj/schema";
import { z } from "zod";
import { entryOf, InputError, idSchema, zodProblems } from "./input-errors.ts";

/*
 * The photos a bag shows, from its `model.photos` rows. The files are not in this repository: a Worker of their own
 * serves them under `/photos/`, and this repository holds only each file's hash. Only the owner's own photos need
 * no maker permission (ADR-0013).
 */

const OWN_FOLDER = "carry-journal";
export const brandIdSchema = idSchema.refine((id) => id !== OWN_FOLDER);

/** The formats every photo is served in, and the most bytes a file of each may have. */
export const PHOTO_FORMATS = {
  avif: { type: "image/avif", maxBytes: 56_000, largeMaxBytes: 120_000 },
  webp: { type: "image/webp", maxBytes: 103_500, largeMaxBytes: 180_000 },
} as const;

/** One photo file as the live site must serve it. */
export interface Photo {
  /** The id of the model whose page shows it. */
  bag: string;
  /** Its path on the site: `/photos/<maker>/<name>-<first eight characters of sha256>-<width>.<format>`. */
  path: string;
  type: string;
  sha256: string;
  maxBytes: number;
}

const sha256 = z.string().regex(/^[0-9a-f]{64}$/);
const line = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .regex(/^[^<>@\p{C}]+$/u);
const url = publicCatalogueSchema.shape.references.shape.makers.element.shape.url;
const photoRow = z.strictObject({
  trim: publicCatalogueSchema.shape.models.element.shape.photos.unwrap().element.shape.trim,
  file: z
    .string()
    .max(120)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*\/[a-z0-9]+(?:-[a-z0-9]+)*$/),
  alt: line(240),
  caption: line(240),
  versions: z
    .array(
      z
        .string()
        .max(120)
        .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    )
    .min(1)
    .max(20),
  widths: z.tuple([z.literal(640), z.int().min(641).max(1600)]),
  credit_text: line(120),
  credit_url: url.optional(),
  source_page: url.optional(),
  view: z.enum(["front", "back", "side", "three-quarter", "detail", "unknown"]).optional(),
  edits: line(120).optional(),
  sha256: z.strictObject({ avif: sha256, webp: sha256, avif_large: sha256, webp_large: sha256 }),
});

/** A photo of the retired page, kept as a record and never published. A row with a published row's keys is not one. */
const isOldRecord = (row: unknown): boolean =>
  typeof row === "object" &&
  row !== null &&
  "file" in row &&
  typeof row.file === "string" &&
  row.file.startsWith("img/") &&
  !("alt" in row) &&
  !("sha256" in row);

/**
 * The canonical gallery of one model, with version labels merged at its first occurrence. Throws, naming `path` and the row's number, on a row that is
 * malformed or lacks permission under ADR-0013.
 */
export function galleryOf(
  path: string,
  model: { id: string; brand: string; collab?: string | undefined; photos?: readonly unknown[] | undefined },
  brands: Readonly<Record<string, { image_permission?: { status?: string | undefined } | undefined }>>,
  versions: readonly { slug: string; name: string }[],
) {
  const gallery: NonNullable<import("@cj/schema").PublicModel["photos"]> = [];
  const seen = new Map<string, { signature: string; photo: (typeof gallery)[number] }>();
  for (const [i, raw] of (model.photos ?? []).entries()) {
    if (isOldRecord(raw)) continue;
    const where = `${path}: model.photos.${i}`;
    const result = photoRow.safeParse(raw);
    if (!result.success) throw new InputError(`${where}: ${zodProblems(result.error, photoRow)}`);
    const row = result.data;
    const maker = row.file.split("/")[0] ?? "";
    if (maker === OWN_FOLDER) {
      if ("source_page" in row || "credit_url" in row)
        throw new InputError(`${where}: omit source_page and credit_url for the owner's photos`);
      const credit = row.edits === undefined ? "Carry Journal" : "Carry Journal, edited";
      if (row.credit_text !== credit) throw new InputError(`${where}: credit_text must be ${credit}`);
    } else {
      if (row.source_page === undefined) throw new InputError(`${where}: source_page required`);
      if (maker !== model.brand && maker !== model.collab)
        throw new InputError(`${where}: file: not in the folder of the model's brand or collab`);
      if (entryOf(brands, maker)?.image_permission?.status !== "granted")
        throw new InputError(`${where}: its maker's image_permission is not granted in data/brands.yaml`);
      if (
        maker === "carryology" &&
        (row.credit_url === undefined || !/^(?:www\.)?carryology\.com$/.test(new URL(row.credit_url).hostname))
      )
        throw new InputError(`${where}: Carryology credit_url backlink required`);
    }
    if (
      new Set(row.versions).size !== row.versions.length ||
      row.versions.some((slug) => !versions.some((v) => v.slug === slug))
    )
      throw new InputError(`${where}: versions must be unique and belong to this bag`);
    const labels = row.versions.map((slug) => versions.find((v) => v.slug === slug) as { slug: string; name: string });
    const paths = {
      avif: photoPath(row.file, row.sha256.avif, 640, "avif"),
      webp: photoPath(row.file, row.sha256.webp, 640, "webp"),
      avif_large: photoPath(row.file, row.sha256.avif_large, row.widths[1], "avif"),
      webp_large: photoPath(row.file, row.sha256.webp_large, row.widths[1], "webp"),
    };
    const photo = {
      paths,
      trim: row.trim,
      widths: row.widths,
      sha256: row.sha256,
      alt: row.alt,
      caption: row.caption,
      viewer_caption: row.caption === row.alt ? row.alt : `${row.alt} · ${row.caption}`,
      versions: labels,
      tile_label: "",
      credit_text: row.credit_text,
      ...(row.credit_url === undefined ? {} : { credit_url: row.credit_url }),
    };
    const signature = JSON.stringify({
      ...photo,
      versions: [],
      source_page: row.source_page,
      view: row.view,
      edits: row.edits,
    });
    const previous = seen.get(row.file);
    if (previous) {
      if (previous.signature !== signature) throw new InputError(`${where}: conflicting shared photo`);
      for (const label of labels)
        if (!previous.photo.versions.some((v) => v.slug === label.slug)) previous.photo.versions.push(label);
    } else {
      seen.set(row.file, { signature, photo });
      gallery.push(photo);
    }
  }
  for (const photo of gallery)
    photo.tile_label = [
      versions.length > 1 ? photo.versions.map((v) => v.name).join(" / ") : "",
      photo.caption === "36L shown" ? photo.caption : "",
    ]
      .filter(Boolean)
      .join(" · ");
  return gallery;
}

/** Each file uses its own hash, shared with the private encoder. */
export const photoPath = (file: string, hash: string, width: number, format: "avif" | "webp") =>
  `/photos/${file}-${hash.slice(0, 8)}-${width}.${format}`;

/** All four files for every canonical picture, in first-occurrence order. */
export function photosOf(
  path: string,
  model: { id: string; brand: string; collab?: string | undefined; photos?: readonly unknown[] | undefined },
  brands: Readonly<Record<string, { image_permission?: { status?: string | undefined } | undefined }>>,
  versions: readonly { slug: string; name: string }[],
): Photo[] {
  return galleryOf(path, model, brands, versions).flatMap((row) =>
    (["avif", "webp", "avif_large", "webp_large"] as const).map((key) => {
      const format = key.startsWith("avif") ? "avif" : "webp";
      return {
        bag: model.id,
        path: row.paths[key],
        sha256: row.sha256[key],
        type: PHOTO_FORMATS[format].type,
        maxBytes: key.endsWith("_large") ? PHOTO_FORMATS[format].largeMaxBytes : PHOTO_FORMATS[format].maxBytes,
      };
    }),
  );
}
