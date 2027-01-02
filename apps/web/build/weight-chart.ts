import { createHash } from "node:crypto";
import type { ChartDetails, Fabric, PublicBuild, PublicModel, WeightChart } from "@cj/schema";
import { chartName } from "../src/chart.ts";
import { openingKey } from "../src/drawing-sets.ts";
import type { DrawingSet } from "../src/drawings.ts";
import { buildFabrics, fabricNames, formatCapacity, formatFabric, shownFabrics } from "../src/format.ts";
import { formatPrice } from "../src/listing-view.ts";
import { formatPounds } from "../src/scripts/units.ts";
import type { SizedBuild } from "../src/view.ts";
import { allVersions, estimateOf, isSized, modelSummary, sizedModels, versionName } from "../src/view.ts";
import type { Shape } from "../src/weight/draw.ts";
import { draw, records } from "../src/weight/draw.ts";
import type { ScaleName } from "./weight-scale.ts";
import { chartScale, fabrics } from "./weight-scale.ts";

function serialize([tag, attrs, children]: Shape): string {
  const content =
    typeof children === "string"
      ? children.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
      : (children?.map(serialize).join("") ?? "");
  return `<${tag}${Object.entries(attrs)
    .map(([k, v]) => ` ${k}="${v}"`)
    .join("")}>${content}</${tag}>`;
}
/** The guides' lines inside the plot, for the copy a page in forced colours draws over the still picture. */
function rays(
  shapes: readonly Shape[],
  { left, bottom, top: ceiling }: { left: number; bottom: number; top: number },
): string {
  return shapes
    .flatMap(([, , children]) => (typeof children === "object" ? children : []))
    .filter(([, { class: name }]) => name === "ray")
    .flatMap(([, { d }]) => String(d).slice(1).split(" M"))
    .map((segment) => {
      const [x = 0, y = 0, right = 0, top = 0] = segment.split(/[ L]/).map(Number);
      const from = Math.max(0, (left - x) / (right - x), (y - bottom) / (y - top));
      const to = Math.min(1, (y - ceiling) / (y - top));
      const point = (v: number) => [x + v * (right - x), y - v * (y - top)].map((n) => n.toFixed(1)).join(" ");
      return from < to ? `M${point(from)}L${point(to)}` : "";
    })
    .join("");
}

const volumeWords = (model: PublicModel): [] | [string] => {
  const words = estimateOf(model);
  return words ? [words] : [];
};

/** A bag's name beside its mark, with its volume when that is our estimate. */
const chartLabel = (model: PublicModel) => [chartName(model), ...volumeWords(model)].join(", ");

/**
 * For a bag that expands or compresses: its volumes in words, then the weight and the other volumes of the first version
 * that does. The chart finds that version by its weight and starts the bar at the bag's one volume, so it stops the build
 * where a version of the bag would make either wrong.
 */
function otherVolumes(slug: string, builds: readonly SizedBuild[]): [] | [string, number, ...number[]] {
  const build = builds.find((b) => b.expandsTo || b.compressesTo);
  if (!build) return [];
  const { capacityLitres, compressesTo, expandsTo, weightGrams } = build;
  const wrong = builds.find(
    (b) =>
      b.capacityLitres !== capacityLitres ||
      (b.weightGrams === weightGrams &&
        (b.expandsTo?.litres !== expandsTo?.litres || b.compressesTo?.litres !== compressesTo?.litres)),
  );
  if (wrong)
    throw new Error(
      `${slug}: the weight chart has one volume bar for a bag, so ${wrong.slug} needs the same volume_l as ${build.slug}` +
        " and, at the same weight, the same expands_to_l and compresses_to_l",
    );
  const words = [formatCapacity(capacityLitres)];
  if (compressesTo) words.push(`compresses to ${formatCapacity(compressesTo.litres)}`);
  if (expandsTo) words.push(`expands to ${formatCapacity(expandsTo.litres)}`);
  return [words.join(", "), weightGrams, ...[compressesTo, expandsTo].flatMap((v) => v?.litres ?? [])];
}

/** The versions on sale, lightest first, then the others: the first gets the largest mark. */
function chartOrder(model: PublicModel): SizedBuild[] {
  const { current } = modelSummary(model);
  const last = (b: PublicBuild) => Number(!current.includes(b));
  return model.builds.filter(isSized).toSorted((a, b) => last(a) - last(b) || a.weightGrams - b.weightGrams);
}

/** The fabric of each point a version has on the chart: one for each of its fabrics, or the one the whole list shares. */
const pointFabrics = (build: PublicBuild, oneFabric?: Fabric) => (oneFabric ? [oneFabric] : buildFabrics(build));

/**
 * What the chart's popup adds to the chart's data, in the same order. `drawings` are the sets the cards show, and
 * `oneFabric` is the chart's own.
 */
export function chartDetails(
  models: readonly PublicModel[],
  drawings: Readonly<Record<string, DrawingSet>>,
  oneFabric?: Fabric,
): ChartDetails {
  const makers: string[] = [];
  const fabricList: string[] = [];
  const place = (list: string[], value: string) => (list.includes(value) ? list.indexOf(value) : list.push(value) - 1);
  const bags = sizedModels(models).map((model): ChartDetails["bags"][number] => {
    const builds = chartOrder(model);
    const [first] = builds;
    const others = (b: SizedBuild) => `${b.compressesTo?.litres} ${b.expandsTo?.litres}`;
    // The chart's data gives a bag's other volumes once, and the popup gives each version's weight for each of them.
    const wrong = first && builds.find((b) => others(b) !== others(first));
    if (wrong)
      throw new Error(
        `${model.slug}: the weight chart's popup shows every version at the same volumes, so ${wrong.slug} needs the same` +
          ` expands_to_l and compresses_to_l as ${first.slug}`,
      );
    return [
      place(makers, model.brand),
      drawings[openingKey(model)]?.front.src ?? null,
      builds.map((b) => [
        allVersions(model).length > 1 ? versionName(b) : "",
        place(fabricList, shownFabrics(b).join(" · ")),
        b.listPrice ? formatPrice(b.listPrice) : "",
        pointFabrics(b, oneFabric).length,
      ]),
    ];
  });
  return { makers, fabrics: fabricList, bags };
}

/** A file of this text at an address that changes with it, and the digest a script checks it against. */
function hashedAsset(kind: string, ext: string, text: string) {
  const hash = createHash("sha256").update(text).digest();
  const file = `assets/${kind}-${hash.toString("hex").slice(0, 8)}.${ext}`;
  return { file, text, url: `/${file}`, integrity: `sha256-${hash.toString("base64")}` };
}

/** The popup's details as the file its script fetches when the chart is first used. */
export const detailsAsset = (...of: Parameters<typeof chartDetails>) =>
  hashedAsset("chart-details", "json", JSON.stringify(chartDetails(...of)));

/** The most bags a half-height chart holds. */
const SHORT_CHART = 13;

/** The chart's scale, with its break only where every density line keeps its caption, at three widths and in both units. */
async function captionedScale(bags: ReturnType<typeof records>, name: ScaleName, short: boolean) {
  const captions = (scale: ReturnType<typeof chartScale>) =>
    Promise.all(
      [278, 348, 1082].flatMap((width) =>
        [false, true].map(async (imperial) => {
          const height = short ? 560 : width < 500 ? 1000 : 1120;
          const { shapes } = await draw(bags, width, height, null, imperial, false, async () => {}, [], scale);
          return new Set<string>(JSON.stringify(shapes).match(/"\d+ (g\/L|L\/lb)"/g));
        }),
      ),
    );
  const scale = chartScale(bags, name);
  if (!scale.skip) return scale;
  const whole = chartScale(bags, name, false);
  const [cut, all] = [await captions(scale), await captions(whole)];
  // Which lines, not how many: a break can gain one caption and lose another.
  return all.every((lines, i) => [...lines].every((line) => cut[i]?.has(line))) ? scale : whole;
}

/**
 * `oneFabric` is the fabric every version listed shares: the readout names each bag's versions in place of it. A version
 * in two fabrics is a point in each at the same place, which the chart draws as one mark.
 */
export async function weightAssets(models: readonly PublicModel[], scale: ScaleName = "backpacks", oneFabric?: Fabric) {
  const source = sizedModels(models);
  const short = source.length <= SHORT_CHART;
  const points = source.map((m): WeightChart["models"][number] => {
    const builds = chartOrder(m);
    const volumes = otherVolumes(m.slug, builds);
    return [
      m.slug,
      `${m.brand} ${m.name}`,
      chartLabel(m),
      ["structured", "ultralight", "packable"].indexOf(m.buildClass),
      builds.flatMap((b) => {
        const ownName = allVersions(m).length > 1 ? versionName(b) : "";
        const name = oneFabric ? ownName : b.alsoFabrics && fabricNames(b);
        return pointFabrics(b, oneFabric).map((fabric): WeightChart["models"][number][4][number] => [
          b.capacityLitres,
          b.weightGrams,
          (fabrics as readonly string[]).indexOf(formatFabric(fabric)),
          formatPounds(b.imperialWeight),
          ...(name === undefined ? ([] as const) : ([name] as const)),
        ]);
      }),
      ...(volumes.length ? volumes : volumeWords(m)),
    ];
  });
  const bags = records(points);
  const dimensions = await captionedScale(bags, scale, short);
  const files = new Map<string, string>();
  function asset(kind: string, ext: string, text: string) {
    const { file, url, integrity } = hashedAsset(kind, ext, text);
    files.set(file, text);
    return { url, integrity };
  }
  async function picture(width: number, height: number) {
    const { shapes, packed, plot, screen } = await draw(
      bags,
      width,
      height,
      null,
      false,
      false,
      async () => {},
      undefined,
      dimensions,
    );
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" font-family="Arial,sans-serif" font-size="12" font-weight="bold" color="#182739"><rect width="100%" height="100%" fill="#fafbfa"/><style>text{paint-order:stroke;stroke:#fafbfa;stroke-width:3.5px;stroke-linejoin:round}</style>${shapes.map(serialize).join("")}</svg>`;
    return {
      url: asset("weight-still", "svg", svg).url,
      packed,
      rays: rays(shapes, plot),
      moved: new Set(screen.map((s) => s.x)).size > new Set(screen.map((s) => s.bag.minL)).size,
      split: screen.some((s) => s.dots.some((dot) => dot.fabrics.length > 1)),
    };
  }
  const phone = await picture(348, short ? 560 : 1000),
    wide = await picture(1082, short ? 560 : 1120);
  const data: WeightChart = { models: points, phone: phone.packed, wide: wide.packed, scale: dimensions };
  return {
    files,
    frame: {
      fabrics: oneFabric
        ? []
        : fabrics.map((name, i) => (points.some((m) => m[4].some((b) => b[2] === i)) ? name : "")),
      short,
      sizes: bags.some((b) => new Set(b.builds.map((d) => `${d.litres} ${d.grams}`)).size > 1),
      bars: bags.some((b) => b.maxG > b.minG && b.minL === b.maxL),
      expands: bags.some((b) => b.level),
      moved: phone.moved || wide.moved,
      split: phone.split || wide.split,
      /** The litres the axis leaves out, for a reader who can't see its break. */
      omits: dimensions.skip ? `${dimensions.from} to ${dimensions.to}` : "",
      phone: phone.url,
      wide: wide.url,
      phoneRays: phone.rays,
      wideRays: wide.rays,
      ...asset("weight-chart", "json", JSON.stringify(data)),
    },
  };
}
