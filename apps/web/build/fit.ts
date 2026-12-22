import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Packed, unpack } from "../src/scripts/airlines.ts";
import { sizes } from "../src/scripts/airlines.ts";
import { help, words } from "./fit-labels.ts";

type Rules = Omit<ReturnType<typeof unpack>, "help">;

/** The rules download's smaller form, which `unpack` reverses; it refuses a printed size that does not follow from the
 * piece's limits, so nothing the pipeline wrote is lost. */
export function pack({ rows, bags }: Rules): Omit<Packed, "help"> {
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
  function asset(kind: string, extra: object) {
    const dir = `${path}.fit`;
    const names = readdirSync(dir).filter((n) => n.startsWith(`${kind}-`));
    if (names.length !== 1) throw new Error(`Expected one ${kind}`);
    const bytes = readFileSync(join(dir, names[0] as string), "utf8");
    if (names[0] !== `${kind}-${createHash("sha256").update(bytes).digest("hex")}.json`)
      throw new Error(`Invalid ${kind}`);
    const data = JSON.parse(bytes);
    const text = JSON.stringify({ ...extra, ...(kind === "rules" ? pack(data) : { models: data }) });
    const hash = createHash("sha256").update(text).digest();
    const digest = hash.toString("base64");
    const file = `assets/${kind}-${hash.toString("hex")}.json`;
    files.set(file, text);
    return { url: `/${file}`, integrity: `sha256-${digest}` };
  }
  const { url, integrity } = asset("rules", { help, css: css.rules });
  const summary = asset("summary", { css: css.summary, words, rules: { url, integrity } });
  return { files, summary };
}
