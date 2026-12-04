import { installHook, parseInstallArgs } from "../hooks.ts";
import { REPO_ROOT } from "./root.ts";

// `bun run hooks:install [--force] [--from-local-main]`, once per clone: the launcher it writes serves every worktree
// of the clone.
try {
  installHook(REPO_ROOT, { log: (line) => console.log(line), ...parseInstallArgs(process.argv.slice(2)) });
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
