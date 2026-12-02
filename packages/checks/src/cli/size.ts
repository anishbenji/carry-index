import { evaluateEachFileSizes, evaluateEdgeSizes } from "../edge.ts";
import { evaluateSizeGate } from "../gates.ts";
import { checkBuiltPagesForCubicInches } from "../volume-units.ts";
import { finishGate, REPO_ROOT } from "./run.ts";

finishGate(evaluateSizeGate(REPO_ROOT), () => {
  const edge = evaluateEdgeSizes(REPO_ROOT);
  const each = evaluateEachFileSizes(REPO_ROOT);
  // Units rule 5 (ADR-0052): no built page names cubic inches. It reads the same pages, so it runs with the budgets.
  const volume = checkBuiltPagesForCubicInches(REPO_ROOT);
  for (const line of [...edge.lines, ...each.lines, ...volume.lines]) console.log(line);
  return edge.ok && each.ok && volume.ok;
});
