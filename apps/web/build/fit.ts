import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Bag } from "../src/scripts/airlines.ts";
import type { Packed, unpack } from "../src/scripts/fit.ts";
import { sizes } from "../src/scripts/fit.ts";
import { help, words } from "./fit-labels.ts";

type Rules = Omit<ReturnType<typeof unpack>, "help"> & { bags: Record<string, (Bag | null)[]> };
type PackedBag = Record<string, ([number[], number, string] | Bag | number | null)[]>;

/** The rules download's smaller form, which `unpack` reverses; it refuses a printed size that does not follow from the
 * piece's limits, so nothing the pipeline wrote is lost. */
export function pack({ rows, bags }: Rules): Omit<Packed, "help"> & { bags: PackedBag } {
  return {
    rows: rows.map(([n, url, date, regions, ...pieces]) => {
      const [a, b] = pieces.map(([rule, words, w, strict, printed, weights]) => {
        if (!isDeepStrictEqual(sizes(rule, strict), printed))
          throw new Error(`${n}: printed size does not follow from its limits`);
        return [rule, words, w, strict, weights] as Packed["rows"][number][4];
      }) as [Packed["rows"][number][4], Packed["rows"][number][4]];
      return [n, url, date, regions, a, b];
    }),
    bags: Object.fromEntries(
      Object.entries(bags).map(([slug, versions]) => {
        const seen = versions.map((v) => JSON.stringify(v));
        return [
          slug,
          versions.map((v, i) => {
            const first = seen.indexOf(seen[i] as string);
            return v === null
              ? v
              : first < i
                ? first
                : v[2] === v[3]
                  ? ([v[0], v[1], v[2]] as [number[], number, string])
                  : v;
          }),
        ];
      }),
    ),
  };
}

export function fitAssets(path: string, css: { summary: string; rules: string }) {
  const files = new Map<string, string>();
  function asset(kind: string) {
    const dir = `${path}.fit`;
    const names = readdirSync(dir).filter((n) => n.startsWith(`${kind}-`));
    if (names.length !== 1) throw new Error(`Expected one ${kind}`);
    const bytes = readFileSync(join(dir, names[0] as string), "utf8");
    if (names[0] !== `${kind}-${createHash("sha256").update(bytes).digest("hex")}.json`)
      throw new Error(`Invalid ${kind}`);
    return JSON.parse(bytes);
  }
  /** Each file holds only what every bag shares, so a new bag leaves both, and every page that names them, as they were. */
  function file(kind: string, content: object) {
    const text = JSON.stringify(content);
    const hash = createHash("sha256").update(text).digest();
    const name = `assets/${kind}-${hash.toString("hex")}.json`;
    files.set(name, text);
    return { url: `/${name}`, integrity: `sha256-${hash.toString("base64")}` };
  }
  const { rows, bags } = pack(asset("rules"));
  const counts: Record<string, (number[][] | null)[]> = asset("summary");
  const summary = file("summary", { css: css.summary, words, rules: file("rules", { help, css: css.rules, rows }) });
  const quoted = (text: string) => text.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
  /** A page's markup with each bag's own results on the box that shows them. */
  const place = (html: string) =>
    html
      .replace(/<div class="af" data-slug="([a-z0-9-]+)"/g, (tag, slug: string) =>
        counts[slug]
          ? `${tag} data-counts="${countsText(counts[slug])}" data-sizes="${quoted(JSON.stringify(bags[slug]))}"`
          : tag,
      )
      .replace(
        /<li class="card"[^>]* data-model="([a-z0-9-]+)"[\s\S]*?(?=<li class="card"|<\/ol>)/g,
        (card, slug: string) =>
          counts[slug] ? card.replace('<div class="af"', `$& data-counts="${countsText(counts[slug])}"`) : card,
      );
  return { files, summary, place };
}

/** A bag's results as its markup holds them: versions split by `;`, the four bars by `,`, and each bar's bands by a space. */
export const countsText = (versions: readonly (number[][] | null)[]): string =>
  versions.map((bars) => bars?.map((bands) => bands.join(" ")).join() ?? "").join(";");
