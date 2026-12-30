/**
 * Optimises a signed-off drawing set and puts it in the private store of raw drawings:
 *
 *   bun tools/drawings/optimise-cli.ts <set> <store> <signed-off sketch folder>
 *
 * Writes `<store>/<set>/`, or nothing (exit 1) when any served view is over its size limit at the largest
 * tolerance. A set without a side, a back or a ¾ needs `none`, the views it leaves out, in its `measures.json` first.
 * The sheet of all views is never served: one that cannot be optimised is skipped, and the old one removed.
 * Then check the result with `compare-cli.ts`, and prepare it for the site with `prepare-cli.ts`.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { drawingFile } from "../../apps/web/src/drawings.ts";
import { REPO_ROOT } from "../../packages/checks/src/cli/root.ts";
import { approvedUnscaledFiles } from "../../packages/pipeline/src/public.ts";
import { limitFor } from "./optimise.ts";
import { absentViews, optimiseSet, setArguments, UNSCALED_VIEWS } from "./sketches.ts";

const usage = "optimise-cli.ts <set> <store> <signed-off sketch folder>";
const { set, folder: store, rest } = setArguments(process.argv.slice(2), usage);
const [folder] = rest;
if (!folder) throw new Error(`usage: bun tools/drawings/${usage}`);
const approved = approvedUnscaledFiles(REPO_ROOT);
const rows = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8"))["size-limit-each-file"];
const { fits, report } = optimiseSet(
  set,
  folder,
  join(store, set),
  (name) => limitFor(REPO_ROOT, `drawings/${set}/sketch/${name}`, rows),
  UNSCALED_VIEWS.filter((view) => approved.has(drawingFile(set, view))),
  absentViews(REPO_ROOT, set),
);
for (const line of report) console.log(line);
if (!fits) process.exit(1);
