import { createHash } from "node:crypto";
import type { PublicCatalogue } from "@cj/schema";
import type { z } from "zod";
import { hasDuplicateKeys } from "../../deploy/src/allow-list.ts";
import { inputReader } from "../../deploy/src/repo-read.ts";
import type { Airline, AirlineComment } from "../../schema/src/airlines.ts";
import { airlinesSchema, commentsSchema } from "../../schema/src/airlines.ts";
import { counts, limits } from "./airline-fit.ts";
import { InputError, zodProblems } from "./input-errors.ts";
import { writeAtomically } from "./write.ts";

const digest = (text: string) => createHash("sha256").update(text).digest("hex");

// Zod emits fields in schema order. Dates and how the checker read the units can change on confirmation.
export function evidence(a: Airline) {
  return digest(JSON.stringify(a, (key, value) => (["v", "read", "seed", "from"].includes(key) ? undefined : value)));
}

function parse<T>(file: string, text: string, schema: z.ZodType<T>) {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new InputError(`${file}: invalid JSON`);
  }
  if (hasDuplicateKeys(text)) throw new InputError(`${file}: duplicate key`);
  const result = schema.safeParse(raw);
  if (!result.success) throw new InputError(`${file}: ${zodProblems(result.error, schema)}`);
  return result.data;
}

export function bind(airlines: Airline[], comments: AirlineComment[], today: string) {
  const byName = new Map<string, AirlineComment>();
  for (const c of comments) {
    if (byName.has(c.airline)) throw new InputError(`${c.airline}: duplicate airline comment`);
    byName.set(c.airline, c);
  }
  const changes: string[] = [];
  const rows = airlines.map((a) => {
    const c = byName.get(a.n);
    if (!c) throw new InputError(`${a.n}: missing comment or duplicate airline`);
    byName.delete(a.n);
    const current = evidence(a);
    if (current !== c.evidence) changes.push(`${a.n} (checked ${c.checked ?? "undated"}): ${current}`);
    if (c.expires && today >= c.expires)
      console.warn(`${a.n}: airline comments expired on ${c.expires}. Review the limits and comments.`);
    return [a.n, a.src, a.v, a.r, pieceRow(a, c, "co"), pieceRow(a, c, "pi")] as const;
  });
  for (const name of byName.keys()) throw new InputError(`${name}: comment has no airline`);
  if (changes.length)
    throw new InputError(
      `Review changed airline quotes, scope, sources, limits or units before updating digests:\n${changes.join("\n")}`,
    );
  return rows;
}

const join = (...words: string[]) => words.filter(Boolean).join(" · ");
const approximate = (value: number) => `≈${value.toFixed(1)}`;

/** Rule tuple follows the approved mock. Each comparison carries the sorted axis, metric
 * hundredths and both display figures. Codes 4, 5 and 6 distinguish missing size, prohibited
 * and undated. Undated figures occur only in the earlier text, never in a comparison. */
function pieceRow(a: Airline, c: AirlineComment, key: "co" | "pi") {
  const p = a[key];
  const note = c[key];
  const none = key === "pi" && a.pi.no;
  const strict = key === "co" && c.belowTotal;
  const u = p.units;
  const tests = limits(p).map(({ index, limit, source }) => {
    const total = index === 3;
    const inches = total ? u?.l_in : u?.d_in?.[source];
    const metric = limit / 100;
    return [
      index,
      limit,
      u?.converted.includes(total ? "l" : "d") ? `≈${Math.round(metric)}` : metric,
      inches == null
        ? approximate(metric / 2.54)
        : u?.converted.includes(total ? "l_in" : "d_in")
          ? approximate(inches)
          : inches,
    ] as const;
  });
  const shared = p.kg === null && a.ckg !== null;
  const kg = none ? null : (p.kg ?? a.ckg);
  const wu = shared ? a.cku : u;
  const sizes: string[] = [];
  const weights: string[] = [];
  for (const col of [2, 3] as const) {
    const unit = col === 2 ? " cm" : " in";
    const sides = tests.filter((t) => t[0] !== 3).map((t) => t[col]);
    const total = tests.find((t) => t[0] === 3);
    sizes.push(
      join(
        sides.length ? sides.join(" × ") + unit : "",
        total ? `${(strict ? "< " : "≤ ") + total[col] + unit} total` : "",
      ),
    );
    if (typeof kg === "number") {
      const pounds =
        wu?.lb == null ? approximate(kg / 0.45359237) : wu.converted.includes("lb") ? approximate(wu.lb) : wu.lb;
      const label = col === 2 ? `${(wu?.converted.includes("kg") ? "≈" : "") + kg} kg` : `${pounds} lb`;
      weights.push(join(label + (shared ? " shared" : ""), note.weight));
    }
  }
  if (!a.v) {
    const earlier = sizes.map((s, i) =>
      join(
        "Earlier · reference only · unverified",
        none ? "No personal item" : s || (a.pi.us && key === "pi" ? "under seat" : ""),
        weights[i] ?? "",
        note.size,
      ),
    );
    return [6, "", 0, 0, earlier, 0, 0];
  }
  const rule = none ? 5 : tests.length ? tests : p.d === "inf" || p.l === "inf" ? 0 : 4;
  return [rule, note.size, kg ?? 0, strict ? 1 : 0, 0, tests.length ? sizes : 0, weights.length ? weights : 0];
}

export function buildFit(root: string, out: string, data: PublicCatalogue) {
  const reader = inputReader(root, "data");
  const source = "airlines/airlines.json";
  const notes = "airline-comments.json";
  const airlines = parse(source, reader.read(source), airlinesSchema);
  const comments = parse(notes, reader.read(notes), commentsSchema);
  const rows = bind(airlines, comments, new Date().toISOString().slice(0, 10));
  // Keep both check dates for the bag's 180-day warning (ADR-0034). Listing pages only need counts.
  const bags: Record<string, ([number[], number, string, string] | null)[]> = {};
  const summary: Record<string, (number[][] | null)[]> = {};
  for (const model of data.models) {
    const versions = model.builds.map((b): [number[], number, string, string] | null => {
      const d = b.dimensionsMm;
      if (!d || !b.dimensionsSource || !b.weightSource) return null;
      const sides = [d.height * 10, d.width * 10, d.depth * 10].sort((a, b) => b - a);
      return [sides, b.weightGrams, b.dimensionsSource.checked, b.weightSource.checked];
    });
    bags[model.slug] = versions;
    summary[model.slug] = versions.map((v) => v && counts(airlines, v[0], v[1]));
  }
  const rules = { rows, bags };
  for (const [kind, value] of Object.entries({ summary, rules })) {
    const json = JSON.stringify(value);
    writeAtomically(`${out}.fit/${kind}-${digest(json)}.json`, json);
  }
  return reader.files;
}
