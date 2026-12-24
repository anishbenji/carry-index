import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";

/**
 * A `node --import` for Lighthouse CI (`lhciCommand` in `lighthouse.ts`). Lighthouse CI tries a crashing load three
 * times and reports only the first try's error; this writes what every try printed to `attempts.json` in the working
 * folder, for `attemptsLine`. It only watches: each try's result or error goes on to Lighthouse CI as it was, and a
 * problem here is ignored, since it must never change a run.
 */
type Run = (...args: unknown[]) => Promise<string>;

try {
  const load = createRequire(import.meta.url);
  const runner = load("@lhci/cli/src/collect/node-runner.js") as { prototype: { run: Run } };
  const run = runner.prototype.run;
  let failed: string[] = [];
  const keep = (next: string[]): void => {
    failed = next;
    try {
      writeFileSync("attempts.json", JSON.stringify(failed));
    } catch {}
  };
  runner.prototype.run = async function (...args) {
    try {
      const result = await run.apply(this, args);
      if (failed.length > 0) keep([]);
      return result;
    } catch (error) {
      const { message, stderr, stdout } = Object(error) as Record<string, unknown>;
      keep([...failed, [message, stderr, stdout].join("\n")]);
      throw error;
    }
  };
} catch {}
