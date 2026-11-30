import { evaluateEachFileSizes, evaluateEdgeSizes } from "../edge.ts";
import { evaluateSizeGate } from "../gates.ts";
import { finishGate, REPO_ROOT } from "./run.ts";

finishGate(evaluateSizeGate(REPO_ROOT), () => {
  const edge = evaluateEdgeSizes(REPO_ROOT);
  const each = evaluateEachFileSizes(REPO_ROOT);
  for (const line of [...edge.lines, ...each.lines]) console.log(line);
  return edge.ok && each.ok;
});
