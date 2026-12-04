import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { seal } from "../packages/deploy/src/seal.ts";
import { PUBLIC_SITE } from "../packages/deploy/src/workers.ts";

/**
 * Serves the built site for the end-to-end tests exactly as it would deploy: the deploy gate's own `seal` copies
 * `apps/web/dist/client` by its allow-list into a fresh folder in the system temp folder, beside the config it emits
 * from `PUBLIC_SITE`, and `wrangler dev` serves that sealed folder locally (assets only: `html_handling`,
 * `not_found_handling` and `_headers` behave as on Workers Static Assets). Nothing leaves this machine.
 * `bun e2e/serve.ts <port>`; Playwright starts and stops it (playwright.config.ts). `bun e2e/serve.ts <port> <folder>`
 * seals and serves another built site the same way: the Lighthouse gate's reference release (packages/checks/src/
 * cli/lighthouse-reference.ts), measured after the gate on the same machine for the verdicts that never gate.
 */
const [port, folder, ...extra] = process.argv.slice(2);
if (!port || !/^\d{4,5}$/.test(port) || folder === "" || extra.length > 0) {
  console.error("usage: serve.ts <port> [built site folder]");
  process.exit(2);
}
const repo = fileURLToPath(new URL("../", import.meta.url));
const source = folder === undefined ? `${repo}apps/web/dist/client` : resolve(folder);
const sealed = await seal(source, PUBLIC_SITE, { parent: tmpdir() });
if (!sealed.ok) {
  for (const problem of sealed.problems) console.error(`seal: ${problem.rule}`);
  process.exit(1);
}
const { dir, configPath } = sealed.bundle;
const wrangler = Bun.spawn(
  [
    `${repo}node_modules/.bin/wrangler`,
    "dev",
    "--config",
    configPath,
    "--ip",
    "127.0.0.1",
    "--port",
    port,
    "--inspector-port",
    String(Number(port) + 1000),
  ],
  { cwd: dir, env: { ...process.env, WRANGLER_SEND_METRICS: "false" }, stdio: ["ignore", "inherit", "inherit"] },
);
const stop = (): void => {
  wrangler.kill();
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
const code = await wrangler.exited;
rmSync(dir, { recursive: true, force: true });
process.exit(code);
