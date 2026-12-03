import { join } from "node:path";
import { inCi } from "../ci-log.ts";
import { runCopyVoice } from "../copy-voice-report.ts";
import { REPO_ROOT } from "./root.ts";

// copy-voice on the built site (site audit 0.16): reader copy never narrates the research or the selection. A local
// run prints each failing page by opaque reference and rule id, with the detail in a private file; in CI only counts
// (see copyVoiceReport). A scan that throws prints one fixed line and exits 1 (runCopyVoice). CI runs the rule through
// the deploy gate's `check`, which reports each page by opaque reference.
process.exitCode = runCopyVoice(join(REPO_ROOT, "apps", "web", "dist", "client"), { ci: inCi(process.env) }, (line) =>
  console.log(line),
);
