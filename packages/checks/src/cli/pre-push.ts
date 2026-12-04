import { readFileSync } from "node:fs";
import { checkPush, isObjectId, parsePushInput } from "../pre-push.ts";

// Run by the launcher packages/checks/src/hooks.ts writes, as `pre-push.ts <main commit>`: from a copy of
// origin/main (the copy bun run hooks:install pinned while origin/main has none, never the checkout's), in the root of
// the checkout being pushed, with git's pre-push lines on standard input. It is never given the remote's name or URL.
const main = process.argv[2] ?? "";
let failures: string[];
try {
  if (!isObjectId(main)) throw new Error("the launcher gave no main-branch commit; run bun run hooks:install again");
  const result = checkPush(process.cwd(), main, parsePushInput(readFileSync(0, "utf8")));
  for (const line of result.notes) console.error(`pre-push: ${line}`);
  failures = result.failures;
} catch (error) {
  failures = [(error as Error).message];
}
if (failures.length === 0) {
  console.log(
    "pre-push: privacy checks passed (secret scan, email scan, commit and tag messages, misnamed media, local-only paths, Wrangler configs, commit emails)",
  );
  process.exit(0);
}
console.error("pre-push: push refused; nothing was sent.");
for (const line of failures) console.error(`pre-push: ${line}`);
console.error(
  "pre-push: fix the commits (rewrite them if a commit added the problem) and push again; never use --no-verify.",
);
process.exit(1);
