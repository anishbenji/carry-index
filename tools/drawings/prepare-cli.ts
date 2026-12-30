/**
 * Prepares drawings for the site from the private store of raw ones, whole sets at a time:
 *
 *   bun tools/drawings/prepare-cli.ts --store <folder> <set>… | --all
 *
 * Every drawing is compared with its raw one, and painted beside it in Chromium; when one fails, nothing of its set is
 * written. Preparing gives the same files each time, so this is also the check of committed ones: afterwards
 * `git status` shows no change. The merge check does the same in an empty folder.
 */
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";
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
  }
} finally {
  await browser.close();
}
