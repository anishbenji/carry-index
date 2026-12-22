/**
 * Makes a copy of this checkout under `.scale/<name>/` (ignored by Git) that lists `<bags>` bags: the real catalogue plus
 * synthetic ones cloned from its records, with invented makers and names, varied figures and their own copies of the
 * drawings. Nothing here writes to `data/`, `drawings/` or `apps/` of the checkout itself.
 *
 *   bun tools/scale/generate.ts <bags> [--out .scale/<name>] [--bypass]
 *
 * `--bypass` also lifts the limits that would stop the copy's build, so that everything past them can be measured. Each
 * lifted limit is a literal replacement in `BYPASS`; one that no longer matches the source stops the run.
 */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { YAML } from "bun";
import { DRAWING_BANDS } from "../../apps/web/src/drawing-scale.ts";
import { DRAWINGS } from "../../apps/web/src/drawings.ts";
import { BYPASS } from "./bypass.ts";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Obj = { [key: string]: Json };

const root = resolve(import.meta.dir, "../..");
const args = process.argv.slice(2);
const total = Number(args[0]);
if (!Number.isInteger(total) || total < 1 || total > 5000) throw new Error("usage: generate.ts <bags> [--out dir] [--bypass]");
const at = args.indexOf("--out");
const out = resolve(root, at < 0 ? `.scale/${total}` : (args[at + 1] ?? ""));
if (!out.startsWith(`${root}/.scale/`)) throw new Error("the copy must be inside .scale/");

/** A repeatable random source, so two runs make the same bags. */
let state = 0x9e3779b9;
const random = (): number => {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)] as T;
const between = (low: number, high: number) => low + random() * (high - low);
const round = (value: number, places: number) => Number(value.toFixed(places));

// The copy: tracked files, plus hard-linked packages (the installed tree is large and never written).
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const run = (command: string) => {
  const done = spawnSync("bash", ["-c", command], { cwd: root, stdio: ["ignore", "inherit", "inherit"] });
  if (done.status !== 0) throw new Error(command);
};
run(`git ls-files -z -co --exclude-standard | grep -zv '^tools/scale/' | xargs -0 cp --parents -t '${out}' 2>/dev/null; true`);
for (const dir of [".", ...["apps", "packages", "workers"].flatMap((d) => readdirSync(join(root, d)).map((n) => `${d}/${n}`))])
  if (existsSync(join(root, dir, "node_modules"))) run(`cp -al '${root}/${dir}/node_modules' '${out}/${dir}/node_modules'`);

const read = (path: string) => YAML.parse(readFileSync(join(root, path), "utf8")) as Obj;
const sources = read("data/sources.yaml");
const brands = read("data/brands.yaml");
const originals = readdirSync(join(root, "data/bags")).flatMap((maker) =>
  readdirSync(join(root, "data/bags", maker))
    .filter((name) => name.endsWith(".yaml"))
    .map((name) => ({ file: read(`data/bags/${maker}/${name}`) })),
);
originals.sort((a, b) => (((a.file.model as Obj).id as string) < ((b.file.model as Obj).id as string) ? -1 : 1));
const extra = total - originals.length;
if (extra < 0) {
  // A smaller catalogue than the real one is not needed for this study.
  throw new Error(`the real catalogue already has ${originals.length} bags`);
}

// Invented makers. Their number grows more slowly than the bags', as a catalogue fills out the ranges it covers.
const A = ["Nor", "Vel", "Tam", "Kes", "Or", "Bry", "Hal", "Quil", "Sar", "Dun", "Fen", "Lum", "Mar", "Pel", "Rov", "Tor", "Wex", "Yar", "Zem", "Cal"];
const B = ["dale", "wick", "ora", "stead", "ven", "mark", "field", "ro", "ett", "holm", "by", "and", "ica", "low", "ane"];
const realMakers = new Set(originals.map(({ file }) => (file.model as Obj).brand)).size;
/** `--as 300` keeps the makers of a 300-bag copy, so that a 301-bag one differs from it by one bag alone. */
const as = args.indexOf("--as");
const sized = as < 0 ? total : Number(args[as + 1]);
const makerCount = Math.max(1, Math.round(realMakers * (sized / originals.length) ** 0.75) - realMakers);
const makers: { id: string; name: string }[] = [];
for (let i = 0; makers.length < makerCount; i++) {
  const name = `${A[(i * 7) % A.length]}${B[(i * 11 + Math.floor(i / A.length)) % B.length]}${i >= 300 ? ` ${Math.floor(i / 300) + 1}` : ""}`;
  const id = name.toLowerCase().replace(/ /g, "-");
  if (brands[id] || makers.some((maker) => maker.id === id)) continue;
  makers.push({ id, name });
}
const LINES = ["Harbour", "Summit", "Transit", "Atlas", "Field", "Metro", "Ridge", "Canal", "Drift", "Signal", "Ember", "Quarry", "Tidal", "Meadow", "Beacon", "Orbit", "Cinder", "Lattice", "Passage", "Willow"];
const KINDS: Readonly<Record<string, readonly string[]>> = {
  backpack: ["Pack", "Daypack", "Travel Pack", "Backpack"],
  sling: ["Sling", "Sling Pro", "Day Sling"],
  crossbody: ["Crossbody", "Sacoche"],
  pouch: ["Pouch", "Organiser"],
  tote: ["Tote"],
  duffel: ["Duffel"],
  briefcase: ["Briefcase"],
  satchel: ["Satchel"],
};

// Words the real points use, to vary a clone's text so the pages don't compress better than real ones would.
const words = [
  ...new Set(
    originals
      .flatMap(({ file }) => (file.claims as Obj[]).map((claim) => String(claim.text ?? "")))
      .join(" ")
      .match(/\b[a-z]{5,9}\b/g) ?? [],
  ),
].filter((word) => !/^(?:mine|ours|owned|build|builds|picked|bought|cubic|inch)/.test(word));
const vary = (text: string) => text.replace(/\b[a-z]{5,9}\b/g, (word) => (random() < 0.3 ? pick(words) : word));

/** Which unit a clone's maker gives, as its original's does: a figure we convert says so on every line that shows it. */
const given = (figures: Obj | undefined, unit: string): string =>
  ((figures?.[unit] as Obj | undefined)?.from as string | undefined) ?? (unit === "metric" ? "maker" : "converted");

const drawingRows: string[] = [];
const names = new Set<string>();
/** Data/sources.yaml has a 1 MB limit in the guarded reader; the copy keeps one file, as the real one does. */
for (let i = 0; i < extra; i++) {
  // Round-robin over a shuffle keeps the real mix of types, versions, fabrics and drawings.
  const original = originals[(i * 29 + 7) % originals.length] as (typeof originals)[number];
  const from = original.file.model as Obj;
  const oldId = from.id as string;
  const maker = i < makers.length ? (makers[i] as { id: string; name: string }) : pick(makers);
  const volume = ((original.file.variants as Obj[])[0] as Obj).volume_l as number;
  const grow = between(0.75, 1.3);
  const lighter = between(0.8, 1.25);
  // A clone stays in its original's volume band (`DRAWING_BANDS`), as its drawings and size do.
  const litres = (value: number): number => {
    const next = scaled(value);
    const edges = DRAWING_BANDS[from.category as keyof typeof DRAWING_BANDS] ?? [];
    return edges.some((edge) => value < edge !== next < edge) ? value : next;
  };
  const scaled = (value: number) => (value < 10 ? Math.max(0.3, round(value * grow, 1)) : Math.max(1, Math.round(value * grow)));
  let label = "";
  do label = `${pick(LINES)} ${pick(KINDS[from.category as string] ?? ["Bag"])} ${random() < 0.4 ? `${Math.ceil(between(1, 6))} ` : ""}${litres(volume)}L`;
  while (names.has(`${maker.id} ${label}`));
  names.add(`${maker.id} ${label}`);
  const id = `${maker.id}-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  const code = `syn-${String(i).padStart(4, "0")}`;
  const oldCode = DRAWINGS[oldId];
  const cited = new Map<string, string>();
  const variantIds = new Map((original.file.variants as Obj[]).map((v, n) => [v.id as string, `${id}-v${n + 1}`]));
  const clone = (value: Json, key = ""): Json => {
    if (Array.isArray(value)) return value.map((item) => clone(item, key));
    if (value && typeof value === "object")
      return Object.fromEntries(Object.entries(value).map(([name, item]) => [variantIds.get(name) ?? name, clone(item, name)]));
    if (typeof value !== "string") return value;
    if (variantIds.has(value) && key !== "source" && key !== "page" && key !== "sources" && key !== "looked_at") return variantIds.get(value) as string;
    if (["source", "page", "sources", "looked_at", "id"].includes(key) && sources[value] && !variantIds.has(value) || (["source", "page", "sources", "looked_at"].includes(key) && sources[value])) {
      if ((sources[value] as Obj).kind === "own") return value;
      const known = cited.get(value) ?? `${value}-s${i}`;
      if (!cited.has(value)) {
        cited.set(value, known);
        sources[known] = { ...(sources[value] as Obj), url: `https://example.com/${known}`, archived: null };
      }
      return known;
    }
    if (key === "text") return vary(value);
    if (key === "url") return `https://example.com/${id}`;
    if (oldCode && key === "file") return value.replaceAll(`${oldCode}/`, `${code}/`).replaceAll(`${oldCode}-sketch`, `${code}-sketch`);
    return value;
  };
  const file = clone(original.file) as Obj;
  const model = file.model as Obj;
  Object.assign(model, { id, brand: maker.id, label });
  delete model.collab;
  delete model.photos;
  for (const variant of file.variants as Obj[]) {
    // A discontinued version cites an archived copy of its own page, which an invented page has none of.
    delete variant.discontinued;
    if (typeof variant.volume_l === "number") variant.volume_l = litres(variant.volume_l);
    const units = variant.units as { weight?: Obj; dims?: Obj } | undefined;
    if (typeof variant.weight_g === "number") {
      let grams = Math.max(20, Math.round((variant.weight_g * grow * lighter) / 5) * 5);
      const lb = round(grams / 453.59237, 2);
      const from = given(units?.weight, "metric");
      if (from === "converted") grams = Math.round(lb * 453.59237);
      variant.weight_g = grams;
      if (units?.weight)
        units.weight = { metric: { g: grams, from }, imperial: { lb, from: given(units.weight, "imperial") } };
    }
    if (variant.dims_cm) {
      // The height sets the scale a whole list is drawn at, and today's smallest and widest bags already meet its two
      // limits, so one outlier would stop the build (`drawing-scale.ts`). The clones keep their originals' heights.
      const scale = between(0.88, 1.08);
      const dims = Object.fromEntries(
        Object.entries(variant.dims_cm as Record<string, number>).map(([side, cm]) => [side, side === "h" ? cm : Math.max(1, Math.round(cm * scale * 2) / 2)]),
      ) as Record<string, number>;
      const from = given(units?.dims, "metric");
      const inches = (value: number) => round(value / 2.54, 1);
      if (from === "converted") for (const side in dims) dims[side] = round(inches(dims[side] ?? 0) * 2.54, 1);
      variant.dims_cm = dims;
      if (units?.dims) {
        const cm = [dims.h, dims.w, dims.d] as number[];
        units.dims = { metric: { cm, from }, imperial: { in: cm.map(inches), from: given(units.dims, "imperial") } };
      }
    }
    const price = variant.price as Obj | undefined;
    if (typeof price?.amount === "number") price.amount = Math.max(9, Math.round(price.amount * between(0.7, 1.4)));
  }
  mkdirSync(join(out, "data/bags", maker.id), { recursive: true });
  // JSON is YAML, and is read by the same parser.
  writeFileSync(join(out, "data/bags", maker.id, `${id}.yaml`), `${YAML.stringify(file, null, 2)}\n`);
  if (oldCode) {
    drawingRows.push(`  [${JSON.stringify(id)}, ${JSON.stringify(code)}, ${JSON.stringify(oldCode)}],`);
    const folder = join(out, "drawings", code, "sketch");
    mkdirSync(folder, { recursive: true });
    for (const name of readdirSync(join(root, "drawings", oldCode, "sketch")).filter((name) => name.startsWith(`${oldCode}-sketch-`)))
      cpSync(join(root, "drawings", oldCode, "sketch", name), join(folder, name.replace(oldCode, code)));
  }
}
for (const { id, name } of makers) brands[id] = { name, site: "https://example.com", country: "Nowhere", country_checked: false };
writeFileSync(join(out, "data/sources.yaml"), `${YAML.stringify(sources, null, 2)}\n`);
writeFileSync(join(out, "data/brands.yaml"), `${YAML.stringify(brands, null, 2)}\n`);
// The clones share their originals' measurements, under their own drawing set.
const table = join(out, "apps/web/src/drawings.ts");
writeFileSync(
  table,
  `${readFileSync(table, "utf8")}
for (const [slug, code, from] of [
${drawingRows.join("\n")}
] as [string, string, string][]) {
  (DRAWINGS as Record<string, string>)[slug] = code;
  for (const rows of [BODY_BOXES, BODY_CENTRES, SCALED_VIEWS, LISTING_FIT, ISO_PRESENCE] as Record<string, unknown>[])
    if (rows[from] !== undefined) rows[code] = rows[from];
}
`,
);
if (args.includes("--bypass"))
  for (const { file, from, to } of BYPASS) {
    const path = join(out, file);
    const text = readFileSync(path, "utf8");
    if (!text.includes(from)) throw new Error(`bypass: ${file} no longer holds ${JSON.stringify(from)}`);
    writeFileSync(path, text.replaceAll(from, to));
  }
console.log(`${out}: ${total} bags (${extra} synthetic), ${realMakers + makerCount} makers`);
