import { createHash } from "node:crypto";
import type { PublicModel, WeightChart } from "@cj/schema";
import { chartName } from "../src/chart.ts";
import { formatFabric } from "../src/format.ts";
import { formatPounds } from "../src/scripts/units.ts";
import type { ScaleName, Shape } from "../src/weight/draw.ts";
import { draw, fabrics, records, SCALES } from "../src/weight/draw.ts";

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
function rays(shapes: readonly Shape[], { left, bottom }: { left: number; bottom: number }): string {
  return shapes
    .flatMap(([, , children]) => (typeof children === "object" ? children : []))
    .filter(([, { class: name }]) => name === "ray")
    .map(([, { d }]) => {
      const [x = 0, y = 0, right = 0, top = 0] = String(d).slice(1).split(/[ L]/).map(Number);
      const from = Math.max(0, (left - x) / (right - x), (y - bottom) / (y - top));
      return `M${[x + from * (right - x), y - from * (y - top)].map((n) => n.toFixed(1)).join(" ")}L${right.toFixed(1)} ${top.toFixed(1)}`;
    })
    .join("");
}
export async function weightAssets(source: readonly PublicModel[], scale: ScaleName = "backpacks") {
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
    const { shapes, packed, plot } = await draw(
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
    return { url: asset("weight-still", "svg", svg).url, packed, rays: rays(shapes, plot) };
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
