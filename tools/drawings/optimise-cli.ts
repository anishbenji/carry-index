/**
 * Optimises a signed-off drawing set for the site:
 *
 *   bun tools/drawings/optimise-cli.ts <set> <signed-off sketch folder>
 *
 * Writes `drawings/<set>/sketch/`, or nothing (exit 1) when any served view is over its size limit at the largest
 * tolerance. Then check the result with `compare-cli.ts`.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT } from "../../packages/checks/src/cli/root.ts";
import { fitDrawing, limitFor, TOLERANCES } from "./optimise.ts";
import { readSketch, SERVED_VIEWS, setArguments, sketchName, UNSERVED_VIEWS } from "./sketches.ts";

const { set, folder } = setArguments(process.argv.slice(2), "optimise-cli.ts <set> <signed-off sketch folder>");
const pkg = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8"));
const written = new Map<string, string>();
let over = false;

for (const view of [...SERVED_VIEWS, ...UNSERVED_VIEWS]) {
  const name = sketchName(set, view);
  const svg = readSketch(folder, name);
  const served = (SERVED_VIEWS as readonly string[]).includes(view);
  if (svg === undefined) {
    if (served) throw new Error(`${name}: not in ${folder}`);
    continue;
  }
  // The sheet and a fifth view never reach the site, so no size limit applies and the smallest tolerance will do.
  const limit = served ? limitFor(REPO_ROOT, `drawings/${set}/sketch/${name}`, pkg["size-limit-each-file"]) : Infinity;
  const { text, tolerance, size, fits } = fitDrawing(svg, limit);
  written.set(name, text);
  if (!fits) over = true;
  const verdict = fits ? "" : `: OVER at the largest tolerance, ${TOLERANCES.at(-1)}`;
  console.log(
    `${name}: ${svg.length} B to ${text.length} B, tolerance ${tolerance}, served ${size} B` +
      `${served ? ` of ${limit} B` : " (not served)"}${verdict}`,
  );
}

if (over) {
  console.log(`${set}: nothing written`);
  process.exit(1);
}
const out = join(REPO_ROOT, "drawings", set, "sketch");
mkdirSync(out, { recursive: true });
for (const [name, text] of written) writeFileSync(join(out, name), text);
console.log(`${set}: ${written.size} files written to drawings/${set}/sketch`);
