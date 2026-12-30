/**
 * Prepares drawings for the site from the private store of raw ones, whole sets at a time:
 *
 *   bun tools/drawings/prepare-cli.ts --store <folder> <set>… | --all
 *
 * Every drawing is compared with its raw one, and painted beside it in Chromium; when one fails, nothing of its set is
 * written. Preparing gives the same files each time, so this is also the check of committed ones: afterwards
 * `git status` shows no change. The merge check does the same in an empty folder.
 *
 * For sets given by name it also prints each view's `of`, which `measures.json` records with what was measured in it.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";
import { measureMark, PREPARED_ROWS, readRows } from "../../apps/web/build/prepared-drawings.ts";
import { REPO_ROOT } from "../../packages/checks/src/cli/root.ts";
import { paintDifference } from "./paint.ts";
import { allSets, prepareSet } from "./prepare.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { store: { type: "string", default: "" }, all: { type: "boolean", default: false } },
});
const { store, all } = values;
if (!store) throw new Error("name the store of raw drawings: --store <folder>");
if (all === positionals.length > 0) throw new Error("give either sets or --all");

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  for (const set of all ? allSets(REPO_ROOT, store) : positionals) {
    const names = await prepareSet(REPO_ROOT, store, set, async (raw, shown, cut) => {
      const { problems } = await paintDifference(page, raw, shown, cut);
      return problems;
    });
    console.log(`${set}: ${names.length} prepared`);
    if (all) continue;
    const rows = readRows(set, readFileSync(join(REPO_ROOT, "drawings", set, "sketch", PREPARED_ROWS), "utf8"));
    for (const [name, row] of Object.entries(rows)) {
      const view = /-(front|side|back|iso)\.svg$/.exec(name)?.[1];
      if (view) console.log(`  ${view}: "of": "${measureMark(row)}"`);
    }
  }
} finally {
  await browser.close();
}
