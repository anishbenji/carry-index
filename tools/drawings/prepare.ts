import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  checkPreparedSet,
  cleanDrawing,
  compactDrawing,
  inkFrame,
  inRawFrame,
  reframe,
  servedDrawing,
  viewBoxOf,
} from "../../apps/web/build/drawings.ts";
import type { PreparedRow } from "../../apps/web/build/prepared-drawings.ts";
import { digest, PREPARED_ROWS, writeRows } from "../../apps/web/build/prepared-drawings.ts";
import { rawProblem } from "./against-raw.ts";
import { cutAtItsFrame } from "./paint.ts";

/**
 * What a raw drawing and its prepared one, both in the raw frame, draw differently, and what the prepared one loses when
 * `cut` at its own frame; nothing when they pass.
 */
export type Paint = (raw: string, shown: string, cut: string) => Promise<string[]>;

/** A raw drawing as the site serves it, its numbers compared with the raw ones, and its row. */
export function prepareDrawing(raw: string): { text: string; row: PreparedRow } {
  if (cleanDrawing(raw) !== raw) throw new Error("not cleaned: import it with optimise-cli.ts");
  const frame = viewBoxOf(raw);
  if (!frame.every(Number.isInteger)) throw new Error("its viewBox is not in whole units");
  const served = servedDrawing(raw);
  const grid = viewBoxOf(served)[2] / frame[2];
  if (grid !== 1 && grid !== 3) throw new Error(`it is drawn on a grid of ${grid}`);
  const text = reframe(served, frame, inkFrame(raw));
  if (cleanDrawing(text) !== text || compactDrawing(text) !== text) throw new Error("preparing it again changes it");
  const row: PreparedRow = { raw: digest(raw), frame, grid, file: digest(text) };
  const problem = rawProblem(raw, text, row);
  if (problem) throw new Error(problem);
  return { text, row };
}

/** A set's folder of drawings. Refused when it is a link: what is written to it would land somewhere else. */
function sketchFolder(repo: string, set: string): string {
  const folder = join(repo, "drawings", set, "sketch");
  if (lstatSync(folder, { throwIfNoEntry: false })?.isSymbolicLink())
    throw new Error(`drawings/${set}/sketch is a link, not a folder`);
  return folder;
}

const svgNames = (folder: string): string[] =>
  existsSync(folder)
    ? readdirSync(folder, { withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name.endsWith(".svg"))
        .map(({ name }) => name)
        .sort()
    : [];
const readText = (folder: string, name: string) => readFileSync(join(folder, name), "utf8");

/**
 * Prepares the store's whole set into the repository, painting each drawing beside its raw one, or writes nothing. A
 * drawing the store does not have is removed. The merge check runs this too, into an empty folder, and compares.
 */
export async function prepareSet(repo: string, store: string, set: string, paint: Paint): Promise<string[]> {
  const names = svgNames(join(store, set));
  if (!names.length) throw new Error(`the store has no drawings of ${set}`);
  const stray = names.find((name) => !name.startsWith(`${set}-sketch-`));
  if (stray) throw new Error(`${set}/${stray} is not named as a drawing of ${set}`);
  const folder = sketchFolder(repo, set);
  const texts = new Map<string, string>();
  const rows: Record<string, PreparedRow> = {};
  for (const name of names)
    try {
      const raw = readText(join(store, set), name);
      const { text, row } = prepareDrawing(raw);
      const problems = await paint(raw, inRawFrame(text, row), cutAtItsFrame(text, row));
      if (problems.length) throw new Error(problems.join("; "));
      texts.set(name, text);
      rows[name] = row;
    } catch (error) {
      throw new Error(`${set}/${name}: ${error instanceof Error ? error.message : error}`);
    }
  const written = writeRows(rows);
  checkPreparedSet(set, texts, written);
  mkdirSync(folder, { recursive: true });
  for (const [name, text] of texts) writeFileSync(join(folder, name), text);
  writeFileSync(join(folder, PREPARED_ROWS), written);
  for (const name of svgNames(folder)) if (!texts.has(name)) rmSync(join(folder, name));
  return names;
}

const foldersIn = (root: string): string[] =>
  readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
    .map(({ name }) => name);

/** Every set the repository or the store has: one that only the repository has must stop an import of them all. */
export function allSets(repo: string, store: string): Set<string> {
  const here = foldersIn(join(repo, "drawings")).filter((set) => existsSync(sketchFolder(repo, set)));
  return new Set([...here, ...foldersIn(store)]);
}

/**
 * Checks the tracked drawings of every set against its rows, whether or not a bag's record names the set: the build reads
 * only the approved ones. Returns the sets. Throws, naming the file, on the first fault.
 */
export function checkTracked(repo: string): string[] {
  const tracked = execFileSync("git", ["ls-files", "-z", "--", "drawings"], { cwd: repo, encoding: "utf8" });
  const namesBySet = new Map<string, string[]>();
  for (const path of tracked.split("\0")) {
    if (!path.endsWith(".svg") && !path.endsWith(`/${PREPARED_ROWS}`)) continue;
    const [, set, name] = /^drawings\/([^/]+)\/sketch\/([^/]+)$/.exec(path) ?? [];
    if (!set || !name) throw new Error(`${path}: a drawing belongs in drawings/<set>/sketch`);
    namesBySet.set(set, [...(namesBySet.get(set) ?? []), name]);
  }
  for (const [set, names] of namesBySet) {
    const texts = new Map(names.map((name) => [name, readText(sketchFolder(repo, set), name)]));
    const rows = texts.get(PREPARED_ROWS);
    texts.delete(PREPARED_ROWS);
    checkPreparedSet(set, texts, rows);
  }
  return [...namesBySet.keys()];
}
