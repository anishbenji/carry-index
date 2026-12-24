import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ATTEMPTS_FILE, attemptsLine, lhciCommand } from "../src/lighthouse.ts";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

describe.skipIf(process.platform === "win32")("the reasons of a crashed load's attempts", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "carry-attempts-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  /** Runs the real Lighthouse CI for one load; each Lighthouse it starts is a stand-in that runs the next of `loads`. */
  function collect(loads: string[]) {
    const bin = join(dir, "node");
    const cases = loads.map((load, i) => `${i + 1}) ${load} ;;`).join("\n");
    writeFileSync(bin, `#!/bin/sh\necho x >> loads\ncase $(($(wc -l < loads))) in\n${cases}\nesac\n`);
    chmodSync(bin, 0o755);
    const { command, args } = lhciCommand(ROOT, [
      "collect",
      "--no-lighthouserc",
      "--numberOfRuns=1",
      "--url=https://example.com/",
    ]);
    expect(command).toBe("node");
    const node = spawnSync("sh", ["-c", "command -v node"], { encoding: "utf8" }).stdout.trim();
    const env = { PATH: `${dir}:${process.env.PATH}`, HOME: dir, CHROME_PATH: "/bin/sh" };
    return spawnSync(node, args, { cwd: dir, env, encoding: "utf8" });
  }
  const crash = (code: string) => `echo "Runtime error encountered: It broke. (${code})" >&2; exit 1`;

  it("keeps all three, where Lighthouse CI itself reports only the first", () => {
    const run = collect([crash("NO_NAVSTART"), crash("NO_FCP"), "echo oddity >&2; exit 1"]);
    expect(run.status).toBe(1);
    expect(run.stdout + run.stderr).toContain("NO_NAVSTART");
    expect(run.stdout + run.stderr).not.toContain("NO_FCP");
    expect(attemptsLine(readFileSync(join(dir, ATTEMPTS_FILE), "utf8"))).toBe(
      "lighthouse: that load's attempts: 1 NO_NAVSTART, 2 NO_FCP, 3 unrecognised",
    );
    expect(readFileSync(join(dir, "loads"), "utf8")).toBe("x\nx\nx\n");
  });

  it("leaves a load that recovers as it was, with nothing kept for a later crash to show", () => {
    const run = collect([crash("NO_NAVSTART"), `echo '{"lighthouseVersion":"13"}'; exit 0`]);
    expect(run.status).toBe(0);
    expect(run.stdout).toContain("Run #1...done.");
    expect(readFileSync(join(dir, ATTEMPTS_FILE), "utf8")).toBe("[]");
  });

  it("writes nothing when no attempt fails", () => {
    expect(collect([`echo '{"lighthouseVersion":"13"}'; exit 0`]).status).toBe(0);
    expect(existsSync(join(dir, ATTEMPTS_FILE))).toBe(false);
  });

  it("says no detail for a missing, empty or malformed record, and never prints the record's own text", () => {
    for (const bad of [undefined, "", "{", "null", "[]", "{}", '"text"']) {
      expect(attemptsLine(bad)).toBe("lighthouse: that load's attempts: no detail");
    }
    expect(attemptsLine(JSON.stringify([7, "secret=leak123\n::error::forged"]))).toBe(
      "lighthouse: that load's attempts: 1 unrecognised, 2 unrecognised",
    );
  });
});
