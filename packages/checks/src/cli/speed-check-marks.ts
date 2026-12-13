import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { ShadowRunArtifact } from "../speed-check.ts";
import { SPEED_CHECK_CONSTANTS, summarizeShadowRuns } from "../speed-check.ts";

function collectJsonFiles(inputs: readonly string[]): string[] {
  const out: string[] = [];
  const walk = (target: string): void => {
    const st = statSync(target);
    if (st.isFile()) {
      if (target.endsWith(".json")) out.push(target);
      return;
    }
    if (st.isDirectory()) {
      for (const entry of readdirSync(target).sort()) walk(join(target, entry));
    }
  };
  for (const input of inputs) walk(input);
  return out;
}

const args = Bun.argv.slice(2);
if (args.length === 0) {
  console.error("usage: speed-check-marks.ts <artifact-dir-or-json...>");
  process.exit(2);
}

const files = collectJsonFiles(args);
const runs: ShadowRunArtifact[] = [];
for (const file of files) {
  const parsed = JSON.parse(readFileSync(file, "utf8")) as Partial<ShadowRunArtifact>;
  if (parsed.version === 1 && Array.isArray(parsed.pages) && Array.isArray(parsed.errors)) {
    runs.push(parsed as ShadowRunArtifact);
  }
}

const summary = summarizeShadowRuns(runs);
const fmtMs = (v: number | null): string => (v === null ? "pending" : `${v}ms`);
const fmtPct = (v: number | null): string => (v === null ? "n/a" : `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`);

console.log(`speed-check switchover marks (${summary.totalRuns} saved run(s)):`);
console.log(`  Distinct PRs:        ${summary.distinctPrs} / ${summary.targetPrs}`);
console.log(`  AWS runs:            ${summary.awsRuns} / ${summary.targetAwsRuns}`);
console.log(`  Runs with page fail: ${summary.runsWithPageFailures} (0 allowed on unchanged pages)`);
console.log(`  Measurement errors:  ${summary.measurementErrors} (0 allowed)`);
console.log(
  `  AWS 10-run median:   layout=${fmtMs(summary.awsMedianBlinkMs)} (ref ${SPEED_CHECK_CONSTANTS.refBlinkMs}, ${fmtPct(summary.awsBlinkDiffPct)})  script=${fmtMs(summary.awsMedianJsMs)} (ref ${SPEED_CHECK_CONSTANTS.refJsMs}, ${fmtPct(summary.awsJsDiffPct)})`,
);
if (summary.awsDriftWarning) console.log(`  AWS drift warning:   ${summary.awsDriftWarning}`);
for (const row of summary.failedPageRows) {
  console.log(
    `  Page fail:           PR #${row.prNumber ?? "main"} (${row.commit.slice(0, 8)}) ${row.path}: ${row.failures.join("; ")}`,
  );
}
console.log(
  `  Switchover status:   ${summary.readyForPr2 ? "READY FOR PR 2" : `NOT READY (${summary.blockers.join("; ")})`}`,
);
