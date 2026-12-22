import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { PublicModel, WeightChart } from "@cj/schema";
import { chartName } from "../src/chart.ts";
import { formatFabric } from "../src/format.ts";
import { formatPounds } from "../src/scripts/units.ts";
import { allVersions, versionName } from "../src/view.ts";
import type { ScaleName, Shape } from "../src/weight/draw.ts";
import { draw, fabrics, records, SCALES } from "../src/weight/draw.ts";
import type { PackedChart } from "../src/weight/pack.ts";
import { poundsText, slugOf, unpackChart } from "../src/weight/pack.ts";

function serialize([tag, attrs, children]: Shape): string {
  const content =
    typeof children === "string"
      ? children.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
      : (children?.map(serialize).join("") ?? "");
  // A picture's marks can't be pointed at, so they need no bag, and a tenth of a unit is finer than any screen shows.
  const shown = (value: string | number, name: string) =>
    typeof value === "number" || name === "d"
      ? String(value).replace(/\d+\.\d{2,}/g, (n) => String(+(+n).toFixed(2)))
      : value;
  return `<${tag}${Object.entries(attrs)
    .filter(([k]) => !k.startsWith("data-") && k !== "class")
    .map(([k, v]) => ` ${k}="${shown(v, k)}"`)
    .join("")}>${content}</${tag}>`;
}
function packChart(source: readonly PublicModel[], { models, phone, wide }: WeightChart): PackedChart {
  const a = [...new Set(source.map((m) => m.brand))];
  const versions = models.flatMap((m) => m[4]);
  /** Only the values that differ from what the reader's side works out. */
  const others = (values: readonly (readonly [string, string])[]) =>
    Object.fromEntries(values.flatMap(([value, expected], i) => (value === expected ? [] : [[i, value]])));
  return {
    a,
    b: source.map((m) => a.indexOf(m.brand)),
    n: source.map((m) => m.name),
    c: models.map((m) => m[3]).join(""),
    k: models.map((m) => m[4].length),
    l: versions.map(([litres]) => litres),
    g: versions.map(([, grams]) => grams),
    f: versions.map(([, , fabric]) => fabric).join(""),
    s: others(models.map(([slug, full]) => [slug, slugOf(full)])),
    h: others(models.map(([, , short], i) => [short, source[i]?.name ?? ""])),
    p: others(versions.map(([, grams, , pounds]) => [pounds, poundsText(grams)])),
    // A one-fabric list names its versions, all of them or none.
    ...(versions.some((each) => each[4] !== undefined) && { v: versions.map((each) => each[4] ?? "") }),
    phone,
    wide,
  };
}
/** The most bags a half-height chart holds. */
const SHORT_CHART = 12;

/** `oneFabric` names each bag's versions in the readout, in place of a fabric they all share. */
export async function weightAssets(
  source: readonly PublicModel[],
  scale: ScaleName = "backpacks",
  oneFabric: boolean = false,
) {
  const short = source.length <= SHORT_CHART;
  const models: WeightChart["models"] = source.map((m) => [
    m.slug,
    `${m.brand} ${m.name}`,
    chartName(m),
    ["structured", "ultralight", "packable"].indexOf(m.buildClass),
    m.builds
      .toSorted((a, b) => a.weightGrams - b.weightGrams)
      .map((b) => [
        b.capacityLitres,
        b.weightGrams,
        fabrics.indexOf(formatFabric(b.fabric)),
        formatPounds(b.imperialWeight),
        ...(oneFabric ? ([allVersions(m).length > 1 ? versionName(b) : ""] as const) : ([] as const)),
      ]),
  ]);
  const bags = records(models);
  const files = new Map<string, string>();
  function asset(kind: string, ext: string, text: string) {
    const hash = createHash("sha256").update(text).digest();
    const file = `assets/${kind}-${hash.toString("hex").slice(0, 8)}.${ext}`;
    files.set(file, text);
    return { url: `/${file}`, integrity: `sha256-${hash.toString("base64")}` };
  }
  async function picture(width: number, height: number) {
    const { shapes, packed, rays, screen } = await draw(
      bags,
      width,
      height,
      null,
      false,
      false,
      async () => {},
      undefined,
      SCALES[scale],
    );
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" font-family="Arial,sans-serif" font-size="12" font-weight="bold" color="#182739"><rect width="100%" height="100%" fill="#fafbfa"/><style>text{paint-order:stroke;stroke:#fafbfa;stroke-width:3.5px;stroke-linejoin:round}</style>${shapes.map(serialize).join("")}</svg>`;
    return { url: asset("weight-still", "svg", svg).url, packed, rays, moved: screen.some((s) => s.laneOffset > 0) };
  }
  const phone = await picture(348, short ? 560 : 1000),
    wide = await picture(1082, short ? 560 : 1120);
  const data: WeightChart = { models, phone: phone.packed, wide: wide.packed };
  const packed = packChart(source, data);
  if (!isDeepStrictEqual(unpackChart(packed), data)) throw new Error("the packed weight chart does not unpack");
  return {
    files,
    frame: {
      fabrics: oneFabric
        ? []
        : fabrics.map((name, i) => (models.some((m) => m[4].some((b) => b[2] === i)) ? name : "")),
      short,
      sizes: bags.some((b) => new Set(b.builds.map((d) => `${d.litres} ${d.grams}`)).size > 1),
      bars: bags.some((b) => b.maxG > b.minG && b.minL === b.maxL),
      moved: phone.moved || wide.moved,
      phone: phone.url,
      wide: wide.url,
      phoneRays: phone.rays,
      wideRays: wide.rays,
      ...asset("weight-chart", "json", JSON.stringify(packed)),
    },
  };
}
