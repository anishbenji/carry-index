import type { PublicModel } from "@cj/schema";
import { curlyQuotes } from "./markdown.ts";

type Trim = { left: number; right: number };

/** Quantize position first, then widen until neither retained edge can move inward. */
function tileTrim({ left, right }: Trim): { width: number; position: number } {
  const position = left + right === 0 ? 50 : Math.round((left * 100) / (left + right));
  const removed = Math.min(
    position === 0 ? 1000 : (left * 100) / position,
    position === 100 ? 1000 : (right * 100) / (100 - position),
  );
  return { width: 100 - Math.floor(removed / 10), position };
}

export function photoClass(trim: Trim): string {
  const { width, position } = tileTrim(trim);
  return `pw-${width} px-${position}`;
}

/** The rules these bags' photos use; a bag page's sheet takes its own bag's alone. 1% palettes cap them. */
export function photoRules(models: readonly PublicModel[]): string {
  const widths = new Set<number>();
  const positions = new Set<number>();
  for (const model of models)
    for (const photo of model.photos ?? []) {
      const { width, position } = tileTrim(photo.trim);
      widths.add(width);
      positions.add(position);
    }
  return (
    [...widths]
      .sort((a, b) => a - b)
      .map((width) => `.pw-${width}{--pw:${width / 100}}`)
      .join("") +
    [...positions]
      .sort((a, b) => a - b)
      .map((position) => `.px-${position}{--px:${position}%}`)
      .join("") +
    photoPaneRules(models)
  );
}

/**
 * Phone crops still paint the square source at the full tile height. A photo without a caption is a caption row taller,
 * too little to change which file a browser picks.
 */
export function photoSizes(): string {
  return "(min-width: 900px) 187px, min(78vw - 2.15rem, 22rem)";
}

/** Membership uses the same ordered versions as the native card radios. */
export function photoGroups(model: PublicModel, builds: readonly { slug: string }[]) {
  const counts = builds.map(() => 0);
  const credits = new Map<
    string,
    { photo: NonNullable<PublicModel["photos"]>[number]; versions: Set<number>; first: Set<number> }
  >();
  const tiles = (model.photos ?? []).map((photo) => {
    const versions = builds.flatMap((build, i) => (photo.versions.some((v) => v.slug === build.slug) ? [i + 1] : []));
    const first = versions.filter((n) => {
      counts[n - 1] = (counts[n - 1] ?? 0) + 1;
      return (counts[n - 1] ?? 0) <= 4;
    });
    const key = `${photo.credit_text}|${photo.credit_url}`;
    const credit = credits.get(key) ?? { photo, versions: new Set<number>(), first: new Set<number>() };
    versions.forEach((n) => {
      credit.versions.add(n);
    });
    first.forEach((n) => {
      credit.first.add(n);
    });
    credits.set(key, credit);
    const suffix = photo.tile_label.split(" · ").slice(1).join(" · ");
    if (suffix && suffix !== "36L shown") throw new Error(`Unrecognised photo note on ${model.slug}`);
    const note = photo.tile_label.endsWith("36L shown") ? "36L shown" : "";
    const alt = curlyQuotes(photo.alt);
    const caption = curlyQuotes(photo.viewer_caption);
    return {
      photo,
      alt,
      caption: caption === alt ? undefined : caption,
      versions: versions.join(" "),
      first: first.join(" "),
      note,
    };
  });
  const sources = [...credits.values()];
  return {
    tiles,
    credits: sources.map((source, i) => ({
      ...source,
      after: [...source.versions].filter((n) => sources.slice(i + 1).some((next) => next.versions.has(n))),
      afterFirst: [...source.first].filter((n) => sources.slice(i + 1).some((next) => next.first.has(n))),
    })),
    empty: counts.flatMap((count, i) => (count === 0 ? [i + 1] : [])).join(" "),
    more: counts.flatMap((count, i) => (count > 4 ? [i + 1] : [])).join(" "),
  };
}

/** Radios own selection; these rules also work before scripts or without them. */
function photoPaneRules(models: readonly PublicModel[]): string {
  if (!models.some((model) => model.photos?.length)) return "";
  const max = Math.max(...models.filter((model) => model.photos?.length).map((model) => model.builds.length));
  const chosen = (n: number) =>
    n === 1
      ? ':is(.card:has(.bsw input[value="1"]:checked),.card:not(:has(.bsw input:checked)))'
      : `.card:has(.bsw input[value="${n}"]:checked)`;
  const indices = Array.from({ length: max }, (_, i) => i + 1);
  // The drawings need the phone panel's full height, so a photo without a caption grows into its caption's row there.
  return (
    "@supports selector(:has(*)){.media-col [data-pv]{display:none}.photo-label,.photo-caption:not(:has(.photo-note)){display:none}.photo-note{display:inline}" +
    ".media li:not(:has(.photo-note)){--ph:calc(min(78cqw, 22rem) + 2.0625rem)}" +
    indices.map((n) => `${chosen(n)} [data-pv~="${n}"]{display:var(--pd)}`).join("") +
    indices.map((n) => `${chosen(n)} .media-col[data-empty~="${n}"]`).join(",") +
    "{--md:block;--mh:0px;--photos:none;--credit:none;--dh:17.75rem}" +
    "@media(min-width:900px){" +
    indices
      .map((n) => `${chosen(n)} .media-col:not(:has(.morep input:checked)) [data-first]:not([data-first~="${n}"])`)
      .join(",") +
    "{display:none}}}"
  );
}
