import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { checkPush, parsePushInput } from "../pre-push.ts";

// Called by .githooks/pre-push as `pre-push.ts <remote name> <remote url>`, with the pushed refs on standard input,
// in the root of the checkout being pushed (which in the tests is not this repository).
const remote = process.argv[2] ?? "origin";
let failures: string[];
try {
  const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
  failures = checkPush(root, remote, parsePushInput(readFileSync(0, "utf8")));
} catch (error) {
  failures = [(error as Error).message];
}
if (failures.length === 0) {
  console.log("pre-push: secret scan, email scan, local-only paths and bun run wall passed");
  process.exit(0);
}
console.error("pre-push: push refused; nothing was sent.");
for (const line of failures) console.error(`pre-push: ${line}`);
console.error(
  "pre-push: fix the commits (rewrite them if a commit added the problem) and push again; never use --no-verify.",
);
process.exit(1);
