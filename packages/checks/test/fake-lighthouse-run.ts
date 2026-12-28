import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { plugin } from "bun";

/**
 * A `bun --preload` for `lighthouse.test.ts`: runs `src/cli/lighthouse.ts` itself with its local server, Lighthouse CI
 * and every request faked from the plan at `FAKE_LIGHTHOUSE_PLAN`, and logs each one, in order, to `plan.events`.
 */
const plan = JSON.parse(readFileSync(process.env.FAKE_LIGHTHOUSE_PLAN ?? "", "utf8")) as {
  built: string;
  live: string;
  events: string;
  warmUp: unknown[] | null;
  judged: unknown[];
  /** What hangs, if anything: the server never answers, the warm-up load never ends, or only the stop never ends. */
  hangs?: "start" | "load" | "stop";
  /** Whether making the load summaries throws. */
  breaksSummary?: true;
};

/** With a hang, a second takes a millisecond until the warm-up server is told to stop, so no test waits out a limit. */
const real = { setTimeout: globalThis.setTimeout, now: Date.now };
function restoreClock(): void {
  Object.assign(globalThis, { setTimeout: real.setTimeout });
  Date.now = real.now;
}
if (plan.hangs !== undefined) {
  const began = real.now();
  const fast = (run: () => void, ms = 0) => real.setTimeout(run, ms / 1000);
  Object.assign(globalThis, { setTimeout: fast });
  Date.now = () => began + (real.now() - began) * 1000;
  Bun.sleep = ((ms: number) => new Promise<void>((resolve) => fast(resolve, ms))) as typeof Bun.sleep;
}
const log = (event: object): void => appendFileSync(plan.events, `${JSON.stringify(event)}\n`);

function spawnGroup(command: string, args: string[], options: { cwd: string }) {
  if (command === "bun") return serve(args);
  log({ what: "collect", args });
  const live = args.some((arg) => arg.startsWith(`--url=${plan.live}`));
  const reports = live ? plan.judged : plan.warmUp;
  const results = join(options.cwd, ".lighthouseci");
  mkdirSync(results, { recursive: true });
  for (const [i, report] of (reports ?? []).entries()) {
    writeFileSync(join(results, `lhr-${i}.json`), JSON.stringify(report));
  }
  let exit = (_code: number): void => {};
  const exited = new Promise<number>((resolve) => {
    exit = resolve;
  });
  if (live || plan.hangs !== "load") exit(reports === null ? 1 : 0);
  // The real `settle` kills what outlives its grace period (`process-group.test.ts`).
  const settle = async () => {
    exit(1);
    return false;
  };
  return { stdout: null, exited, interrupt() {}, settle };
}

function serve(args: string[]) {
  log({ what: "serve", args });
  let exit = (_code: number): void => {};
  const exited = new Promise<number>((resolve) => {
    exit = resolve;
  });
  const interrupt = (): void => {
    log({ what: "stop" });
    restoreClock();
    if (plan.hangs === undefined) exit(0);
  };
  return { stdout: null, exited, interrupt, settle: async () => plan.hangs === undefined };
}

async function liveFetch(url: string, encoding: string) {
  log({ what: "live", url });
  const path = new URL(url).pathname;
  const bytes = readFileSync(join(plan.built, /\.\w+$/.test(path) ? path : `${path}.html`));
  const sha256 = new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
  // The one header `_headers` sets in `lighthouse.test.ts`; without it the check before the runs retries for 90 s.
  const rawHeaders = ["X-Content-Type-Options", "nosniff"];
  return { status: 200, contentEncoding: encoding, bytes: bytes.length, sha256, rawHeaders };
}

const fakes = { spawnGroup, rawFetch: () => liveFetch, portProbe: () => ({ once() {}, listen: later, close: later }) };
function later(...args: unknown[]): void {
  (args.at(-1) as () => void)();
}
Object.assign(globalThis, { fakes });

globalThis.fetch = (async (url: string) => {
  log({ what: "local", url });
  return new Response("", { status: plan.hangs === "start" ? 503 : 200 });
}) as unknown as typeof fetch;

/** Swaps one line of a source file for a fake; throws when the line is gone, so a fake never silently stops applying. */
const swap = (file: RegExp, from: string, to: string) => ({ file, from, to });
const SWAPS = [
  swap(
    /[\\/]src[\\/]cli[\\/]lighthouse\.ts$/,
    'import { createServer } from "node:net";',
    "const createServer = fakes.portProbe;",
  ),
  swap(
    /[\\/]src[\\/]process-group\.ts$/,
    "export function spawnGroup(",
    "export const spawnGroup = fakes.spawnGroup;\nfunction _real(",
  ),
  swap(
    /[\\/]src[\\/]live-size\.ts$/,
    "export function rawFetch(",
    "export const rawFetch = fakes.rawFetch;\nfunction _real(",
  ),
  ...(plan.breaksSummary
    ? [
        swap(
          /[\\/]src[\\/]lighthouse\.ts$/,
          "export function loadSummaryLines(",
          'export const loadSummaryLines = () => { throw new Error("broken"); };\nfunction _real(',
        ),
      ]
    : []),
];
plugin({
  name: "fake-lighthouse-run",
  setup(build) {
    for (const { file, from, to } of SWAPS) {
      build.onLoad({ filter: file }, ({ path }) => {
        const source = readFileSync(path, "utf8");
        if (!source.includes(from)) throw new Error(`fake-lighthouse-run: ${path} no longer has: ${from}`);
        return { contents: source.replace(from, to), loader: "ts" };
      });
    }
  },
});
