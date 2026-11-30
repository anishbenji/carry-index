import { join } from "node:path";
import { scanSiteVoice } from "../../../deploy/src/copy-voice.ts";
import { REPO_ROOT } from "./root.ts";

// copy-voice on the built site (site audit 0.16): reader copy never narrates the research or the selection. Runs
// after the build in CI; the deploy gate runs the same check. Prints file, phrase and sentence for each finding.
const site = join(REPO_ROOT, "apps", "web", "dist", "client");
const { pages, findings } = scanSiteVoice(site);
for (const f of findings) console.log(`FAIL ${f.file}: "${f.phrase}" in: ${f.sentence}`);
console.log(`copy-voice: ${pages} built page(s) read, ${findings.length} finding(s)`);
if (pages === 0) console.log("FAIL apps/web/dist/client has no built page: run the build first");
process.exit(pages > 0 && findings.length === 0 ? 0 : 1);
