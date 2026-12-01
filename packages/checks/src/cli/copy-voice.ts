import { join } from "node:path";
import { copyVoiceReport, inCi } from "../copy-voice-report.ts";
import { REPO_ROOT } from "./root.ts";

// copy-voice on the built site (site audit 0.16): reader copy never narrates the research or the selection. A local
// run prints file, phrase and sentence for each finding; in CI only counts (see copyVoiceReport). CI runs the rule
// through the deploy gate's `check`, which reports each page by opaque reference.
const report = copyVoiceReport(join(REPO_ROOT, "apps", "web", "dist", "client"), { ci: inCi(process.env) });
for (const line of report.lines) console.log(line);
process.exit(report.exitCode);
