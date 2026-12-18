import { inCi } from "../ci-log.ts";
import { evaluateAssetCoverage, evaluateEachFileSizes, evaluateEdgeSizes } from "../edge.ts";
import { evaluateSizeGate } from "../gates.ts";
import { evaluateRouteBudgets } from "../route-budgets.ts";
import { checkBuiltPagesForCubicInches } from "../volume-units.ts";
import { finishGate, REPO_ROOT } from "./run.ts";

finishGate(evaluateSizeGate(REPO_ROOT), () => {
  const edge = evaluateEdgeSizes(REPO_ROOT);
  const each = evaluateEachFileSizes(REPO_ROOT);
  const coverage = evaluateAssetCoverage(REPO_ROOT);
  const routes = evaluateRouteBudgets(REPO_ROOT);
  // Units rule 5 (ADR-0052): no built page names cubic inches. It reads the same pages, so it runs with the budgets.
  // In CI it prints counts only: the log is public and the deploy gate has not yet checked the pages' words.
  const volume = checkBuiltPagesForCubicInches(REPO_ROOT, { ci: inCi(process.env) });
  for (const line of [...edge.lines, ...each.lines, ...coverage.lines, ...routes.lines, ...volume.lines])
    console.log(line);
  return edge.ok && each.ok && coverage.ok && routes.ok && volume.ok;
});
