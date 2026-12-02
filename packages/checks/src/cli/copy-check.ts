import { join } from "node:path";
import { inCi } from "../ci-log.ts";
import { runCopyCheck } from "../copy-check-report.ts";
import { REPO_ROOT } from "./root.ts";

// copy-check on the built site (site audit 0.16 and F-6): reader copy never narrates the research or the selection,
// uses none of the known AI idioms, and tags claims only with the hub's six tags (docs/writing.md). A local run prints each failing page by opaque reference and rule id, with the detail in a private file; in CI only counts
// (see copyCheckReport). A scan that throws prints one fixed line and exits 1 (runCopyCheck). CI runs the same rules in
// its own step and again through the deploy gate's `check`, which reports each page by opaque reference.
process.exitCode = runCopyCheck(join(REPO_ROOT, "apps", "web", "dist", "client"), { ci: inCi(process.env) }, (line) =>
  console.log(line),
);
