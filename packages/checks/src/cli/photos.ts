import { readPhotos } from "../../../pipeline/src/catalogue.ts";
import { LIVE_REQUEST_TIMEOUT_MS, rawFetch } from "../live-size.ts";
import { PHOTO_DEADLINE_MS, photoProblems } from "../photos.ts";
import { REPO_ROOT } from "./root.ts";

/** `bun run photo-check`: read-only GETs of every photo the bag rows list, on the live site (docs/deploy.md). */
const ORIGIN = "https://carryjournal.com";

const photos = readPhotos(REPO_ROOT);
const deadline = AbortSignal.timeout(PHOTO_DEADLINE_MS);
const problems = await photoProblems(photos, ORIGIN, (url, maxBytes) =>
  rawFetch(LIVE_REQUEST_TIMEOUT_MS, undefined, maxBytes, deadline)(url, "br"),
);
for (const problem of problems) console.error(problem);
console.log(`photo check: ${photos.length} photo file(s) listed, ${problems.length} wrong on ${ORIGIN}`);
process.exitCode = problems.length === 0 ? 0 : 1;
