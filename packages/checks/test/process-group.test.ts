import { afterEach, describe, expect, it } from "vitest";
import type { GroupProcess } from "../src/process-group.ts";
import { spawnGroup } from "../src/process-group.ts";

/** Whether a process with this id still runs (signal 0 checks without sending anything). */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Polls `done` until it holds or `ms` pass; a process takes a moment to go once it is signalled. */
async function eventually(done: () => boolean, ms = 5000): Promise<boolean> {
  for (const start = Date.now(); Date.now() - start < ms; ) {
    if (done()) return true;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return done();
}

/** Every group a test starts, so a failing test cannot leave processes running (and Vitest waiting on them). */
const started: GroupProcess[] = [];
afterEach(async () => {
  for (const group of started.splice(0)) await group.settle(0);
});

/**
 * Starts a Node process that starts a second one running `grandchild` and then waits, as Lighthouse CI starts a
 * Node process for each run. Both write to the piped standard output, collected in `output()`.
 */
function parentOf(grandchild: string): { group: GroupProcess; output: () => string } {
  const parent = `require("node:child_process").spawn(process.execPath, ["-e", ${JSON.stringify(grandchild)}], { stdio: "inherit" }); setInterval(() => {}, 1000);`;
  const group = spawnGroup(process.execPath, ["-e", parent], { stdio: ["ignore", "pipe", "inherit"] });
  started.push(group);
  let text = "";
  group.stdout?.on("data", (chunk: Buffer) => {
    text += chunk.toString();
  });
  return { group, output: () => text };
}

describe.skipIf(process.platform === "win32")("spawnGroup", () => {
  it("interrupts every process in the group with SIGINT, the signal Lighthouse closes its Chromium on", async () => {
    const { group, output } = parentOf(
      `process.on("SIGINT", () => { process.stdout.write("closed\\n"); process.exit(0); }); process.stdout.write("ready\\n"); setInterval(() => {}, 1000);`,
    );
    expect(await eventually(() => output().includes("ready"))).toBe(true);
    group.interrupt();
    expect(await group.exited).toBe("SIGINT");
    expect(await eventually(() => output().includes("closed"))).toBe(true);
    expect(await group.settle(5000)).toBe(true);
  });

  it("kills what is still running in the group once the grace period ends", async () => {
    const { group, output } = parentOf(
      `process.on("SIGINT", () => {}); process.stdout.write(process.pid + "\\n"); setInterval(() => {}, 1000);`,
    );
    expect(await eventually(() => /^\d+\n/.test(output()))).toBe(true);
    const grandchild = Number(output().trim());
    group.interrupt();
    expect(await group.exited).toBe("SIGINT");
    expect(alive(grandchild)).toBe(true);
    expect(await group.settle(200)).toBe(false);
    expect(await eventually(() => !alive(grandchild))).toBe(true);
  });

  it("resolves with the exit code of a child that ends on its own, and stopping it afterwards is harmless", async () => {
    const group = spawnGroup("sh", ["-c", "exit 3"], { stdio: "ignore" });
    expect(await group.exited).toBe(3);
    expect(() => group.interrupt()).not.toThrow();
    expect(await group.settle(1000)).toBe(true);
  });

  it("rejects when the command cannot start", async () => {
    const group = spawnGroup("/nonexistent/carry-lighthouse-command", [], { stdio: "ignore" });
    await expect(group.exited).rejects.toThrow(/ENOENT/);
    expect(() => group.interrupt()).not.toThrow();
    expect(await group.settle(1000)).toBe(true);
  });
});
