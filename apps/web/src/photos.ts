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

/** `.ga1{--ga:1}`, `.ga2{--ga:2}` and so on up to `max`, one digit after another, as they compress best. */
const digitRules = (name: string, max: number): string =>
  Array.from({ length: max }, (_, i) => `.${name}${i + 1}{--${name}:${i + 1}}`).join("");

const PHOTO_DIGIT_CSS =
  ".media li{--pw:calc(1 - (var(--ga,0)*10 + var(--gb,0))/100);--px:calc((var(--xa,0)*10 + var(--xb,0))*1%)}" +
  digitRules("ga", 9) +
  digitRules("gb", 9) +
  digitRules("xa", 10) +
  digitRules("xb", 9);

/**
 * Digit classes for a photo tile's crop (`100 - width` in `ga`/`gb`) and horizontal position (`xa`/`xb`, where `xa10`
 * is 100%). Zero digits emit no class; a crop or position outside the classes stops the build.
 */
export function photoClass(trim: Trim): string {
  const { width, position } = tileTrim(trim);
  const crop = 100 - width;
  if (
    !Number.isInteger(crop) ||
    crop < 0 ||
    crop > 99 ||
    !Number.isInteger(position) ||
    position < 0 ||
    position > 100
  ) {
    throw new Error(`photo crop ${crop} or position ${position} is outside the digit classes`);
  }
  const out: string[] = [];
  if (crop >= 10) out.push(`ga${Math.floor(crop / 10)}`);
  if (crop % 10) out.push(`gb${crop % 10}`);
  if (position >= 10) out.push(`xa${Math.floor(position / 10)}`);
  if (position % 10) out.push(`xb${position % 10}`);
  return out.join(" ");
}

/** Paper takes the wide screen's gallery (gallery.css), three photos to a row, with none split by a page. */
const PHOTO_PRINT_CSS =
  "@media print{.media li{break-inside:avoid}.media ul{grid-template-columns:repeat(3,1fr);background:none}.media-col{border:0}.morep{display:none}}";

/** Gallery rules for photo crops and version panes, or for a second interior drawing on a bag without photos. */
export function photoRules(models: readonly PublicModel[], switchSize = 1): string {
  if (!models.some((model) => model.photos?.length))
    return ".unscaled-panel>figure+figure .vw{margin:1rem auto}.unscaled-panel>figure+figure{break-inside:avoid}";
  return PHOTO_DIGIT_CSS + photoPaneRules(models, switchSize) + PHOTO_PRINT_CSS;
}

/**
 * Rules for a bag with several drawing sets. Without photos the drawing panels are alone in the phone's strip, and a
 * version with one panel gives it the whole width. The choice of size for the airline check lines up with the check, and
 * goes when the list it reads did not load, as the bands under the list do (bag.css). The bag in another state has no
 * size lines, so its rows keep no room for them beside a view or under a ¾.
 */
export function panelRules(model: PublicModel): string {
  return (
    (model.photos?.length ? "" : ".media>figure{flex-grow:1}") +
    (model.builds.some((build) => build.expandsTo?.size)
      ? ".bsw.bands{padding-inline:0}.bands:has(+.af:not(:empty)):not(:has(+.af canvas)){display:none}"
      : "") +
    (model.drawings.some(({ state }) => state)
      ? ".state .dviews{padding-inline:.375rem}.state .vw+.view-iso .im{margin-bottom:0}"
      : "")
  );
}

/**
 * Phone crops still paint the square source at the full tile height. A photo without a caption is a caption row taller,
 * too little to change which file a browser picks; so is the panel's own width, which caps the tile only under 236 px.
 */
export function photoSizes(): string {
  return "(min-width: 900px) 187px, min(75vw + 0.94rem, 22rem)";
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
    const credit = credits.get(key) ?? {
      photo,
      versions: new Set<number>(),
      first: new Set<number>(),
    };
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
      overflow: versions.filter((n) => !first.includes(n)).join(" "),
      note,
    };
  });
  const sources = [...credits.values()];
  return {
    tiles,
    credits: sources.map((source, i) => {
      const after = [...source.versions].filter((n) => sources.slice(i + 1).some((next) => next.versions.has(n)));
      const afterFirst = [...source.first].filter((n) => sources.slice(i + 1).some((next) => next.first.has(n)));
      return {
        photo: source.photo,
        versions: source.versions,
        overflow: [...source.versions].filter((n) => !source.first.has(n)),
        after,
        afterOverflow: after.filter((n) => !afterFirst.includes(n)),
      };
    }),
    empty: counts.flatMap((count, i) => (count === 0 ? [i + 1] : [])).join(" "),
    more: counts.flatMap((count, i) => (count > 4 ? [i + 1] : [])).join(" "),
  };
}

/** Radios own selection; these rules also work before scripts or without them. */
function photoPaneRules(models: readonly PublicModel[], switchSize: number): string {
  const max = Math.max(switchSize, ...models.map((model) => model.builds.length));
  const chosen = (n: number) =>
    n === 1 ? '.card:not(:has(.bsw input:not([value="1"]):checked))' : `.card:has(.bsw input[value="${n}"]:checked)`;
  const indices = Array.from({ length: max }, (_, i) => i + 1);
  // The drawings need the phone panel's full height, so a photo without a caption grows into its caption's row there,
  // and the panel has that height before the photos after the drawings arrive.
  let out =
    "@media screen and (max-width:899px){.media{min-height:calc(var(--tile) + 2.0625rem + 1px)}}" +
    ".media li{display:grid}.photo-label,.photo-caption:not(:has(.photo-note)){display:none}.photo-note{display:inline}.media li:not(:has(.photo-note)){--ph:calc(var(--tile) + 2.0625rem)}";
  // Every bag with photos and versions takes both sets of rules, needed or not: each combination left out would be
  // another stylesheet, and another hash in the bag pages' policy (build/csp.ts).
  if (max > 1) {
    const empty = indices.map((n) => `${chosen(n)} .media-col[data-empty~="${n}"]`);
    out += `${empty.join(",")}{--photos:none;--credit:none}`;
  }
  // A shared photo can fall inside the first four for one version and outside them for another.
  out +=
    max > 1
      ? `@media screen and (min-width:900px){${indices
          .map((n) => `${chosen(n)} .media-col:not(:has(.morep input:checked)) [data-o~="${n}"]`)
          .join(",")}{display:none}}`
      : "@media screen and (min-width:900px){.media-col:not(:has(.morep input:checked)) [data-o]{display:none}}";
  return `@supports selector(:has(*)){${out}}`;
}
