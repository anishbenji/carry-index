import { installHook } from "../hooks.ts";
import { REPO_ROOT } from "./root.ts";

// `bun run hooks:install`, once per clone: the launcher it writes serves every worktree of the clone.
try {
  installHook(REPO_ROOT, { log: (line) => console.log(line) });
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
