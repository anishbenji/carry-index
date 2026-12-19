/**
 * Optimises a signed-off drawing set for the site:
 *
 *   bun tools/drawings/optimise-cli.ts <set> <signed-off sketch folder>
 *
 * Writes `drawings/<set>/sketch/`, or nothing (exit 1) when any served view is over its size limit at the largest
 * tolerance. The sheet of all views is never served: one that cannot be optimised is skipped, and the old one removed.
 * Then check the result with `compare-cli.ts`.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { drawingFile } from "../../apps/web/src/drawings.ts";
import { REPO_ROOT } from "../../packages/checks/src/cli/root.ts";
import { approvedUnscaledFiles } from "../../packages/pipeline/src/public.ts";
import { limitFor } from "./optimise.ts";
import { optimiseSet, setArguments, UNSCALED_VIEWS } from "./sketches.ts";

const { set, folder } = setArguments(process.argv.slice(2), "optimise-cli.ts <set> <signed-off sketch folder>");
const approved = approvedUnscaledFiles(REPO_ROOT);
const rows = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8"))["size-limit-each-file"];
const { fits, report } = optimiseSet(
  set,
  folder,
  join(REPO_ROOT, "drawings", set, "sketch"),
  (name) => limitFor(REPO_ROOT, `drawings/${set}/sketch/${name}`, rows),
  UNSCALED_VIEWS.filter((view) => approved.has(drawingFile(set, view))),
);
for (const line of report) console.log(line);
if (!fits) process.exit(1);
