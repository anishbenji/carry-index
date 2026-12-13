import { parseArgs } from "node:util";
import {
  DEFAULT_REPO,
  DEFAULT_WORKFLOW,
  fetchShadowRunsFromGitHub,
  formatShadowMarksReport,
  reconcileShadowMarks,
} from "../shadow.ts";

let values: { repo?: string; workflow?: string };
try {
  ({ values } = parseArgs({
    args: process.argv.slice(2),
    options: {
      repo: { type: "string" },
      workflow: { type: "string" },
    },
  }));
} catch (err) {
  console.error(`usage: speed-check-marks.ts [--repo owner/name] [--workflow file.yml]\n${String(err)}`);
  process.exit(2);
}

try {
  const { attempts, listingTruncated } = fetchShadowRunsFromGitHub({
    repo: values.repo ?? DEFAULT_REPO,
    workflow: values.workflow ?? DEFAULT_WORKFLOW,
  });
  const summary = reconcileShadowMarks(attempts, { listingTruncated });
  console.log(formatShadowMarksReport(summary));
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
