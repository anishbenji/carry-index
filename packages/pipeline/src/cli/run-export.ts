import { resolve } from "node:path";
import type { DrawingInputs } from "@cj/schema";
import { RepoInputError } from "../../../deploy/src/repo-read.ts";
import { buildFit } from "../airline-data.ts";
import { InputError } from "../input-errors.ts";
import { readPublicExport } from "../public.ts";
import { writeAtomically } from "../write.ts";

const LEFT_OUT = { ownership: "an ownership sentence", "no-source": "a value no check's source covers" } as const;

/**
 * The export command's work, for the repository at `root` and the arguments after the script name (`<outFile>
 * [<inputsFile> [<drawingsFile>]]`); returns the exit code. A failure prints one line (35 r9): the message of an `InputError` or the
 * guarded reader's `RepoInputError`, which hold only file names, field paths, codes and places, or else only the
 * error's kind. Never a stack, a cause or a parser's excerpt, since this runs in public CI logs.
 */
export function runExport(
  root: string,
  args: readonly string[],
  io: { log: (line: string) => void; error: (line: string) => void },
): number {
  const [out, inputs, drawings, ...rest] = args;
  const bad = (arg: string | undefined) => arg === undefined || arg === "" || arg.startsWith("-");
  if (out === undefined || [out, inputs, drawings].some((arg) => arg !== undefined && bad(arg)) || rest.length > 0) {
    io.error("usage: export.ts <outFile> [<inputsFile> [<drawingsFile>]]");
    return 2;
  }
  try {
    let read: readonly string[] = [];
    let drawn: DrawingInputs | undefined;
    const data = readPublicExport(
      root,
      ({ file, field, reason }) => io.log(`catalogue export: left out ${LEFT_OUT[reason]}: ${file} ${field}`),
      (files) => {
        read = files;
      },
      (inputs) => {
        drawn = inputs;
      },
    );
    writeAtomically(resolve(out), `${JSON.stringify(data, null, 2)}\n`);
    // The data files read, for the site build to hand to the build graph's private-path check (35 r9).
    if (inputs !== undefined) {
      const fitFiles = buildFit(root, resolve(out), data);
      writeAtomically(resolve(inputs), `${JSON.stringify([...read, ...fitFiles])}\n`);
    }
    if (drawings !== undefined) writeAtomically(resolve(drawings), `${JSON.stringify(drawn)}\n`);
    const builds = data.models.reduce((n, model) => n + model.builds.length, 0);
    const listed = data.listing.reduce((n, model) => n + model.builds.length, 0);
    io.log(`catalogue export: ${data.models.length} models, ${builds} builds, ${listed} in the section listing`);
    return 0;
  } catch (error) {
    const safe = error instanceof InputError || error instanceof RepoInputError;
    io.error(
      safe
        ? `catalogue export: ${error.message}`
        : `catalogue export: failed (${error instanceof Error ? error.name : typeof error}); run it locally for details`,
    );
    return 1;
  }
}
