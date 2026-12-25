import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ONE_PAGE_PORT } from "./one-page.ts";

const file = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "cj-one-page-"));
process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
const client = join(dir, "client");
const start = (...command: string[]) => Bun.spawn(["bun", ...command], { stdio: ["ignore", "inherit", "inherit"] });
let running = start(file("../apps/web/test/one-page-build.ts"), client);
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => running.kill());
const built = await running.exited;
if (built !== 0) process.exit(built);
running = start(file("serve.ts"), String(ONE_PAGE_PORT), client);
process.exit(await running.exited);
