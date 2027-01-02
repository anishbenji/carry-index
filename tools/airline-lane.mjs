import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isDeepStrictEqual as same } from "node:util";
import { IN_TOL, LB_TOL } from "./airline-checker/lib/units.mjs";

const dir = "data/airlines", verified = dir + "/verified/zz-";
const paths = [dir + "/airlines.json", "data/airline-comments.json", verified + "checker.json", verified + "manual.json"];
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const snapshot = (ref) => paths.map((path) => JSON.parse(git("show", ref + ":" + path)));
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
function index(rows, key) {
  const map = new Map(rows.map((row) => [row[key], row]));
  assert(map.size === rows.length && [...map.keys()].every((n) => typeof n === "string" && n.trim()));
  return map;
}
const fold = (q) => q.toLowerCase().trim().replace(/\s+/g, " ")
  .replace(/(?<=\d) *[×x] *(?=\d)/g, "x").replace(/\bpersonal article\b/g, "personal item");
const printedFigures = [
  ["d", "metric", "d"], ["d", "imperial", "d_in"],
  ["l", "metric", "l"], ["l", "imperial", "l_in"],
  ["kg", "metric", "kg"], ["kg", "imperial", "lb"],
];
function keepsPrinted(old, next) {
  return printedFigures.every(([quantity, system, convertedKey]) => {
    if (!old?.printed?.[quantity]?.includes(system) || old.converted?.includes(convertedKey)) return true;
    // The public label comes from converted. Stable already compares the metric figures.
    return !next.converted?.includes(convertedKey)
      && (system === "metric" || old[convertedKey] == null || same(old[convertedKey], next[convertedKey]));
  });
}
function units(old, u, { d, l, kg }) {
  if (!u) return !old;
  const fits = (x, y, per, tol) => (typeof x === "number" ? typeof y === "number" && Math.abs(y - x / per) <= tol : y == null);
  return (
    u.read >= (old?.read ?? "") &&
    keepsPrinted(old, u) &&
    fits(kg, u.lb, 0.45359237, LB_TOL) &&
    fits(l, u.l_in, 2.54, IN_TOL) &&
    (Array.isArray(d) ? d.every((x, i) => fits(x, u.d_in?.[i], 2.54, IN_TOL)) : u.d_in == null)
  );
}
function stable({ v, quote, cku, co: { units: c, ...co }, pi: { units: p, ...pi }, ...rest }, { evidence, ...comment }) {
  return { quote: fold(quote), co, pi, rest, comment };
}
export function compare(before, after) {
  const maps = (files) => files.map((rows, i) => index(rows, ["n", "airline", "name", "name"][i]));
  const a = maps(before), b = maps(after), routine = [], held = [];
  for (const n of new Set([...a, ...b].flatMap((m) => [...m.keys()]))) {
    const old = a.map((t) => t.get(n)), next = b.map((t) => t.get(n));
    if (same(old, next)) continue;
    const [x, comment, checker, manual] = old, [y, review, update, approval] = next;
    const ok = x && y && comment && review && !same(x, y) && same(manual, approval)
      && (!checker || update?.checked >= checker.checked) && x.v && y.v && y.v >= x.v
      && fold(y.quote) && same(stable(x, comment), stable(y, review))
      && units(x.cku, y.cku, { kg: y.ckg })
      && ["co", "pi"].every((k) => units(x[k].units, y[k].units, y[k]));
    (ok ? routine : held).push(n);
  }
  return { routine, held };
}

export function checkRun(local, today, mtime = (file) => statSync(file).mtime) {
  const pending = local("tools/airline-checker/reports/pending.json");
  for (const file of [pending, local(paths[2])])
    assert.equal(mtime(file).toLocaleDateString("sv-SE", { timeZone: "Asia/Kolkata" }), today, "missed checker run");
  return pending;
}

async function prepare(root, write) {
  const { airlinesSchema, commentsSchema } = await import("../packages/schema/src/airlines.ts");
  const { bind, evidence } = await import("../packages/pipeline/src/airline-data.ts");
  assert(root && realpathSync(root) !== realpathSync(".") && git("rev-parse", "HEAD") === git("rev-parse", "origin/main"));
  assert(!git("status", "--porcelain", "--", dir, paths[1]));
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Kolkata" });
  const local = (path) => root + "/" + path;
  const pending = checkRun(local, today);
  console.log("pending", [...index(read(pending), "name").keys()]);
  const base = snapshot("HEAD");
  const incoming = [read(local(paths[0])), base[1], read(local(paths[2])), read(local(paths[3]))];
  for (const r of incoming[2]) {
    assert(r.status === "verified" && r.by === "airline-checker" && r.carryOn && r.personal && r.quote.trim());
    assert(r.source.startsWith("https://") && r.checked <= today && new Date(r.checked).toISOString().slice(0, 10) === r.checked);
  }
  const rows = airlinesSchema.parse(incoming[0]);
  bind(airlinesSchema.parse(base[0]), commentsSchema.parse(base[1]), today);
  const { routine, held } = compare(base, incoming);
  console.log(routine.length, "routine", held.length, "held", held);
  const take = new Set(routine),
    accepted = index(rows, "n");
  const proposed = base[0].map((x) => (take.has(x.n) ? accepted.get(x.n) : x));
  const comments = base[1].map((c) => (take.has(c.airline) ? { ...c, evidence: evidence(accepted.get(c.airline)) } : c));
  bind(airlinesSchema.parse(proposed), comments, today);
  const checker = index(base[2], "name");
  for (const row of incoming[2]) if (take.has(row.name)) checker.set(row.name, row);
  const temp = mkdtempSync(tmpdir() + "/airlines-");
  try {
    cpSync(dir, temp + "/" + dir, { recursive: true });
    const seed = dir + "/willmybagfit-seed.psv";
    copyFileSync(local(seed), temp + "/" + seed);
    writeFileSync(temp + "/" + paths[2], JSON.stringify([...checker.values()], null, 1));
    execFileSync("python3", [temp + "/" + dir + "/build_airlines.py"]);
    assert.deepEqual(read(temp + "/" + paths[0]), proposed);
    if (write) {
      for (const i of [0, 2]) copyFileSync(temp + "/" + paths[i], paths[i]);
      writeFileSync(paths[1], JSON.stringify(comments, null, 2) + "\n");
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
const [mode, base, head] = process.argv.slice(2);
if (mode === "prepare") await prepare(base, head === "--write");
if (mode === "report" || mode === "compare") {
  const result = compare(snapshot(base), snapshot(head));
  console.log(mode === "report" ? `Airlines: ${result.routine.length} routine, ${result.held.length} held` : JSON.stringify(result));
}
