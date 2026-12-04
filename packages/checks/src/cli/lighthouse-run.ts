import { spawnSync } from "node:child_process";
import { closeSync, mkdirSync, openSync, readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { chromeFlags, collectArgs, lhciEnv } from "../lighthouse.ts";
import type { GroupProcess } from "../process-group.ts";
import { spawnGroup } from "../process-group.ts";
import { REPO_ROOT } from "./root.ts";

/**
 * What the gate's command (`lighthouse.ts`) and the reference's (`lighthouse-reference.ts`) both do to measure a site:
 * serve a sealed build, run one round of Lighthouse CI on it, and read the reports. Each command keeps its own state,
 * interrupts and verdicts.
 */

/** How long an interrupted Lighthouse CI has to close its Chromium before what is left of it is killed. */
export const COLLECT_GRACE_MS = 10_000;

/** Whether `port` on 127.0.0.1 can be bound now, tried by binding it and letting it go. */
export function portIsFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.once("error", () => resolve(false));
    probe.listen(port, "127.0.0.1", () => probe.close(() => resolve(true)));
  });
}

/** Seals and serves a built site on 127.0.0.1:`port` (`e2e/serve.ts`): `apps/web/dist/client`, or `folder`. */
export function serveSealed(port: number, folder?: string) {
  return Bun.spawn(
    ["bun", join(REPO_ROOT, "e2e", "serve.ts"), String(port), ...(folder === undefined ? [] : [folder])],
    {
      cwd: REPO_ROOT,
      stdio: ["ignore", "ignore", "inherit"],
    },
  );
}

/**
 * Starts one round of Lighthouse CI on `origin` in `dir`, in a process group of its own (`spawnGroup`), its output
 * appended to `lhci.log` there; its reports go to `.lighthouseci` there.
 */
export function startCollect(dir: string, origin: string, chrome: string): GroupProcess {
  mkdirSync(dir, { recursive: true });
  const log = openSync(join(dir, "lhci.log"), "a");
  try {
    return spawnGroup(
      join(REPO_ROOT, "node_modules", ".bin", "lhci"),
      collectArgs(origin, chromeFlags(process.platform, process.env, origin)),
      { cwd: dir, env: lhciEnv(process.env, chrome), stdio: ["ignore", log, log] },
    );
  } finally {
    closeSync(log);
  }
}

/** The reports the rounds left in `dir` (Lighthouse CI's `.lighthouseci` folder there). */
export function reportsIn(dir: string): { name: string; lhr: unknown }[] {
  const results = join(dir, ".lighthouseci");
  return readdirSync(results)
    .filter((file) => /^lhr-.*\.json$/.test(file))
    .map((name) => ({ name, lhr: JSON.parse(readFileSync(join(results, name), "utf8")) as unknown }));
}

/** A version string a program prints for `--version`, or null if it does not answer within 10 s. */
export function versionOf(command: string): string | null {
  const result = spawnSync(command, ["--version"], { encoding: "utf8", timeout: 10_000 });
  return result.status === 0 ? result.stdout.trim().split("\n")[0] || null : null;
}

export function packageVersion(name: string): string | null {
  try {
    const { version } = JSON.parse(readFileSync(join(REPO_ROOT, "node_modules", name, "package.json"), "utf8"));
    return typeof version === "string" ? version : null;
  } catch {
    return null;
  }
}

/** Chromium: `CHROME_PATH` when set and not blank, else Playwright's, imported only now (it loads slowly). */
export async function chromePath(): Promise<string> {
  return process.env.CHROME_PATH?.trim() || (await import("@playwright/test")).chromium.executablePath();
}
