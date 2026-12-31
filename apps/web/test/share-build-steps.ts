import type * as childProcess from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import type * as zlib from "node:zlib";
import type * as vite from "vite";
import { inject } from "vitest";

const REAL_EXPORT = join(import.meta.dirname, "../../../packages/pipeline/src/cli/export.ts");

/**
 * `node:child_process` for a file that builds the site many times. A catalogue exporter's files depend only on the
 * repository, so each exporter runs once and every later build is given copies of what it wrote. The real catalogue's
 * are the ones Vitest's global setup exported for this run (`real-catalogue.ts`). A call with any option but `stdio`,
 * the one a build gives, runs for real.
 */
export function sharingExports(real: typeof childProcess): typeof childProcess {
  const written = new Map<string, Buffer[]>();
  const share = (command: string, args: readonly string[], options: object | undefined, run: () => unknown) => {
    const [exporter = "", ...outs] = args;
    const asBuilt = Object.keys(options ?? {}).every((option) => option === "stdio");
    if (command !== "bun" || !exporter.endsWith("export.ts") || !asBuilt) return run();
    if (exporter === REAL_EXPORT && !written.has(exporter)) {
      const file = inject("catalogueFile");
      written.set(
        exporter,
        [file, `${file}.inputs.json`, `${file}.drawings.json`].map((path) => readFileSync(path)),
      );
    }
    const files = written.get(exporter);
    if (!files || files.length < outs.length) {
      const result = run();
      const { status = 0 } = (result ?? {}) as { status?: number | null };
      if (status !== 0) return result;
      written.set(
        exporter,
        outs.map((out) => readFileSync(out)),
      );
      return result;
    }
    for (const [i, out] of outs.entries()) writeFileSync(out, files[i] as Buffer);
    return { status: 0 };
  };
  return {
    ...real,
    spawnSync: ((command: string, args: string[], options?: object) =>
      share(command, args, options, () => real.spawnSync(command, args, options))) as typeof real.spawnSync,
    execFileSync: ((command: string, args: string[], options?: object) =>
      share(command, args, options, () => real.execFileSync(command, args, options))) as typeof real.execFileSync,
  };
}

/** `vite` for the same file: the page code is loaded once, not again for each build, and stays open for the next. */
export function sharingPageCode(real: typeof vite): typeof vite {
  let shared: ReturnType<typeof real.createRunnableDevEnvironment> | undefined;
  return {
    ...real,
    createRunnableDevEnvironment: (...args) => {
      if (shared) return shared;
      shared = real.createRunnableDevEnvironment(...args);
      const ready = shared.init();
      shared.init = () => ready;
      shared.close = async () => {};
      return shared;
    },
  };
}

/** `node:zlib` for the same file: a list page is compressed to check its size once, however many builds write it alike. */
export function sharingCompression(real: typeof zlib): typeof zlib {
  const compressed = new Map<string, Promise<Buffer>>();
  const share = (name: "brotliCompress" | "gzip") => {
    const compress = promisify(real[name]) as (input: string, options: object) => Promise<Buffer>;
    return ((input: string, options: object, done: (error: unknown, file?: Buffer) => void) => {
      const key = JSON.stringify([name, options]) + input;
      const file = compressed.get(key) ?? compress(input, options);
      compressed.set(key, file);
      file.then((result) => done(null, result), done);
    }) as unknown;
  };
  return {
    ...real,
    brotliCompress: share("brotliCompress") as typeof real.brotliCompress,
    gzip: share("gzip") as typeof real.gzip,
  };
}
