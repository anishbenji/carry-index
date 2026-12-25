import { afterEach, expect, it, vi } from "vitest";

vi.mock("../src/gates.ts", () => ({
  evaluateSizeGate: () => ({ kind: "run", lines: ["the gate's line"], command: ["size-limit"] }),
}));
vi.mock("../src/policy-lines.ts", () => ({
  evaluatePolicyLines: () => {
    throw new Error("check stopped");
  },
}));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("prints the gate's lines and runs size-limit before it fails on a check that throws", async () => {
  const done: string[] = [];
  vi.spyOn(console, "log").mockImplementation((line: string) => void done.push(line));
  const spawnSync = ([command]: string[]) => {
    done.push(command?.split("/").at(-1) ?? "");
    return { exitCode: 0 };
  };
  vi.stubGlobal("Bun", { spawnSync });
  await expect(import("../src/cli/size.ts")).rejects.toThrow("check stopped");
  expect(done).toEqual(["the gate's line", "size-limit"]);
});
