import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { inCi } from "../ci-log.ts";
import { evaluateAssetCoverage, evaluateCombinedScripts, evaluateEachFileSizes, evaluateEdgeSizes } from "../edge.ts";
import { evaluateSizeGate } from "../gates.ts";
import { evaluateRouteBudgets } from "../route-budgets.ts";
import { checkBuiltPagesForCubicInches } from "../volume-units.ts";
import { finishGate, REPO_ROOT } from "./run.ts";

finishGate(evaluateSizeGate(REPO_ROOT), () => {
  const headers = join(REPO_ROOT, "apps/web/dist/client/_headers");
  if (existsSync(headers)) {
    let pattern = "";
    for (const line of readFileSync(headers, "utf8")
      .split("\n")
      .map((text) => text.trimEnd())) {
      if (/^[^\s#]/.test(line)) pattern = line;
      if (!line.trimStart().startsWith("Content-Security-Policy:") || !line.includes("'sha256-")) continue;
      const hashes = (directive: string) =>
        line
          .split(directive)[1]
          ?.split(";")[0]
          ?.match(/'sha256-/g)?.length ?? 0;
      console.log(
        `CSP line of ${pattern}: ${line.length} characters, ${hashes("style-src")} style hashes, ${hashes("script-src")} script hashes`,
      );
    }
  }
  const edge = evaluateEdgeSizes(REPO_ROOT);
  const each = evaluateEachFileSizes(REPO_ROOT);
  const combined = evaluateCombinedScripts(REPO_ROOT);
  const coverage = evaluateAssetCoverage(REPO_ROOT);
  const routes = evaluateRouteBudgets(REPO_ROOT);
  // Units rule 5 (ADR-0052): no built page names cubic inches. It reads the same pages, so it runs with the budgets.
  // In CI it prints counts only: the log is public and the deploy gate has not yet checked the pages' words.
  const volume = checkBuiltPagesForCubicInches(REPO_ROOT, { ci: inCi(process.env) });
  for (const line of [
    ...edge.lines,
    ...each.lines,
    ...combined.lines,
    ...coverage.lines,
    ...routes.lines,
    ...volume.lines,
  ])
    console.log(line);
  return edge.ok && each.ok && combined.ok && coverage.ok && routes.ok && volume.ok;
});
