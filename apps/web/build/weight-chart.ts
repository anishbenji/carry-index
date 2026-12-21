import { createHash } from "node:crypto";
import type { PublicModel, WeightChart } from "@cj/schema";
import { chartName } from "../src/chart.ts";
import { formatFabric } from "../src/format.ts";
import { formatPounds } from "../src/scripts/units.ts";
import type { Shape } from "../src/weight/draw.ts";
import { draw, fabrics, records } from "../src/weight/draw.ts";

function serialize([tag, attrs, children]: Shape): string {
  const content =
    typeof children === "string"
      ? children.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
      : (children?.map(serialize).join("") ?? "");
  return `<${tag}${Object.entries(attrs)
    .map(([k, v]) => ` ${k}="${v}"`)
    .join("")}>${content}</${tag}>`;
}
// Rounded up to tenths of a pixel, measured in Archivo 700 at 12px, starting at space.
// The external still image can fall back to the device sans-serif.
const advances = [
  24, 37, 55, 72, 67, 117, 92, 31, 44, 44, 49, 77, 37, 40, 37, 36, 72, 72, 72, 72, 72, 72, 72, 72, 72, 72, 41, 41, 77,
  77, 77, 74, 121, 87, 87, 89, 89, 82, 75, 97, 91, 37, 73, 88, 71, 105, 91, 96, 82, 96, 88, 82, 77, 90, 84, 116, 85, 84,
  79, 42, 36, 42, 77, 63, 28, 70, 73, 69, 73, 71, 39, 73, 73, 32, 32, 69, 32, 107, 73, 74, 73, 73, 46, 67, 42, 73, 66,
  96, 69, 66, 63, 48, 31, 48, 77,
];
export const measureName = (name: string) =>
  [...name].reduce((w, c) => w + (advances[c.charCodeAt(0) - 32] ?? 120), 0) / 10;

export async function weightAssets(source: readonly PublicModel[]) {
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
    const { shapes, packed, rays } = await draw(bags, width, height, null, false, false, measureName, async () => {});
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" font-family="Arial,sans-serif" font-size="12" font-weight="bold" color="#182739"><rect width="100%" height="100%" fill="#fafbfa"/><style>text{paint-order:stroke;stroke:#fafbfa;stroke-width:3.5px;stroke-linejoin:round}@media(prefers-color-scheme:dark){svg{filter:invert(1) hue-rotate(180deg)}}</style>${shapes.map(serialize).join("")}</svg>`;
    return { url: asset("weight-still", "svg", svg).url, packed, rays };
  }
  const phone = await picture(348, 1000),
    wide = await picture(1082, 1120);
  const data: WeightChart = { models, phone: phone.packed, wide: wide.packed };
  return {
    files,
    frame: {
      fabrics: fabrics.map((name, i) => (models.some((m) => m[4].some((b) => b[2] === i)) ? name : "")),
      phone: phone.url,
      wide: wide.url,
      phoneRays: phone.rays,
      wideRays: wide.rays,
      ...asset("weight-chart", "json", JSON.stringify(data)),
    },
  };
}
