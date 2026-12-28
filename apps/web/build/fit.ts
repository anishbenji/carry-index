import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { sizesFile } from "../../../packages/deploy/src/airline-sizes.ts";
import type { Packed, PackedBag, unpack } from "../src/scripts/fit.ts";
import { sizes } from "../src/scripts/fit.ts";
import { help, words } from "./fit-labels.ts";

type Rules = Omit<ReturnType<typeof unpack>, "help" | "bag">;

/** The rules download's smaller form, which `unpack` reverses; it refuses a printed size that does not follow from the
 * piece's limits, so nothing the pipeline wrote is lost. */
export function pack({ rows }: Rules): Omit<Packed, "help"> {
  return {
    rows: rows.map(([n, url, date, regions, ...pieces]) => {
      const [a, b] = pieces.map(([rule, words, w, strict, printed, weights]) => {
        if (!isDeepStrictEqual(sizes(rule, strict), printed))
          throw new Error(`${n}: printed size does not follow from its limits`);
        return [rule, words, w, strict, weights] as Packed["rows"][number][4];
      }) as [Packed["rows"][number][4], Packed["rows"][number][4]];
      return [n, url, date, regions, a, b];
    }),
  };
}

/** A bag's versions with each repeat of an earlier one as its index, and one date where both checks share it. */
export function packBag(versions: ReturnType<typeof unpack>["bag"]): PackedBag {
  const seen = versions.map((v) => JSON.stringify(v));
  return versions.map((v, i) => {
    const first = seen.indexOf(seen[i] as string);
    return v === null ? v : first < i ? first : v[2] === v[3] ? [v[0], v[1], v[2]] : v;
  });
}

/** The fewest files that keep the rules and a reader's file of sizes within budget together at 600 bags; each one more
 * adds to the summary, which readers who never open the airline list download too. */
export const SIZES_FILES = 5;

/** The bags' sizes in the files that hold them. */
export function sizesFiles(bags: Record<string, PackedBag>) {
  const parts = Array.from({ length: SIZES_FILES }, (): Record<string, PackedBag> => ({}));
  for (const [slug, versions] of Object.entries(bags))
    (parts[sizesFile(slug, SIZES_FILES)] as (typeof parts)[number])[slug] = versions;
  return parts;
}

export function fitAssets(path: string, css: { summary: string; rules: string }) {
  const files = new Map<string, string>();
  function exported(kind: string) {
    const dir = `${path}.fit`;
    const names = readdirSync(dir).filter((n) => n.startsWith(`${kind}-`));
    if (names.length !== 1) throw new Error(`Expected one ${kind}`);
    const bytes = readFileSync(join(dir, names[0] as string), "utf8");
    if (names[0] !== `${kind}-${createHash("sha256").update(bytes).digest("hex")}.json`)
      throw new Error(`Invalid ${kind}`);
    return JSON.parse(bytes);
  }
  function asset(kind: string, data: object) {
    const text = JSON.stringify(data);
    const hash = createHash("sha256").update(text).digest();
    const file = `assets/${kind}-${hash.toString("hex")}.json`;
    files.set(file, text);
    return { url: `/${file}`, integrity: `sha256-${hash.toString("base64")}` };
  }
  const { rows, bags }: Rules & { bags: Record<string, ReturnType<typeof unpack>["bag"]> } = exported("rules");
  const packed = Object.fromEntries(Object.entries(bags).map(([slug, v]) => [slug, packBag(v)]));
  const parts = sizesFiles(packed);
  const models: Record<string, number[][][]> = exported("summary");
  const summary = asset("summary", {
    css: css.summary,
    words,
    rules: asset("rules", { help, css: css.rules, ...pack({ rows }) }),
    sizes: parts.map((part) => asset("sizes", part)),
    models,
  });
  const own = Object.fromEntries(
    Object.entries(models).map(([slug, counts]) => [
      slug,
      JSON.stringify([counts, packed[slug]] satisfies [unknown, unknown]),
    ]),
  );
  return { files, summary, own };
}
