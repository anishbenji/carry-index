import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { seal } from "../packages/deploy/src/seal.ts";
import { PUBLIC_SITE } from "../packages/deploy/src/workers.ts";
import { addPhotoAssets } from "./photo-assets.ts";

const port = process.argv[2];
if (!port || !/^\d{4,5}$/.test(port)) {
  console.error("usage: serve.ts <port> [built folder]");
  process.exit(2);
}
const repo = fileURLToPath(new URL("../", import.meta.url));
const sealed = await seal(resolve(process.argv[3] ?? `${repo}apps/web/dist/client`), PUBLIC_SITE, { parent: tmpdir() });
if (!sealed.ok) {
  for (const problem of sealed.problems) console.error(`seal: ${problem.rule}`);
  process.exit(1);
}
const { dir, configPath } = sealed.bundle;
try {
  await addPhotoAssets(repo, sealed.bundle.siteDir);
} catch (error) {
  rmSync(dir, { recursive: true, force: true });
  throw error;
}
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
