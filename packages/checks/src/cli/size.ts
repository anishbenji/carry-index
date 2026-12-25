import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { inCi } from "../ci-log.ts";
import { measuredTogether } from "../compressed-sizes.ts";
import { evaluateAssetCoverage, evaluateCombinedScripts, evaluateEachFileSizes, evaluateEdgeSizes } from "../edge.ts";
import { evaluateSizeGate } from "../gates.ts";
import { evaluatePolicyLines } from "../policy-lines.ts";
import { evaluateRouteBudgets } from "../route-budgets.ts";
import { checkBuiltPagesForCubicInches } from "../volume-units.ts";
import { finishGate, REPO_ROOT } from "./run.ts";

/** Every check beside size-limit's own rows: the lines it prints and whether all passed. */
function judge(): { ok: boolean; lines: string[] } {
  const headers = join(REPO_ROOT, "apps/web/dist/client/_headers");
  const results = [
    evaluatePolicyLines(existsSync(headers) ? readFileSync(headers, "utf8") : ""),
    evaluateEdgeSizes(REPO_ROOT),
    evaluateEachFileSizes(REPO_ROOT),
    evaluateCombinedScripts(REPO_ROOT),
    evaluateAssetCoverage(REPO_ROOT),
    evaluateRouteBudgets(REPO_ROOT),
  ];
  return { ok: results.every((result) => result.ok), lines: results.flatMap((result) => result.lines) };
}

const gate = evaluateSizeGate(REPO_ROOT);
// Settled, not thrown: a check that fails to run must not hide the gate's lines and size-limit's rows, printed first.
const [sizes] = await Promise.allSettled(gate.kind === "run" ? [measuredTogether(judge)] : []);
finishGate(gate, () => {
  if (sizes?.status !== "fulfilled") throw sizes?.reason;
  // Units rule 5 (ADR-0052): no built page names cubic inches. It reads the same pages, so it runs with the budgets.
  // In CI it prints counts only: the log is public and the deploy gate has not yet checked the pages' words.
  const volume = checkBuiltPagesForCubicInches(REPO_ROOT, { ci: inCi(process.env) });
  for (const line of [...sizes.value.lines, ...volume.lines]) console.log(line);
  return sizes.value.ok && volume.ok;
});
