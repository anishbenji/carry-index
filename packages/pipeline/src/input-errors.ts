import { parseDocument } from "yaml";
import type { z } from "zod";

/*
 * Errors from repository input, safe for a public CI log (35 r9, P1): every YAML and Zod failure the pipeline reports
 * names the file, a kind or code and a place (a line and column, or a field path), never a parser's or Zod's own
 * message, an excerpt of the text, a value or a cause chain. The export command prints the message of an
 * `InputError` (and of the guarded reader's `RepoInputError`) and only the kind of anything else.
 */

/** A failure in repository input whose message holds only file names, field paths, ids, codes and places. */
export class InputError extends Error {
  override readonly name = "InputError";
}

/**
 * The YAML document in `text`, as plain data. A syntax error throws `<path>: YAML <code> at line L, column C`; an
 * unreadable document (an alias bomb, for one) throws `<path>: YAML could not be read`. Warnings are not printed.
 */
export function readYaml(path: string, text: string): unknown {
  const doc = parseDocument(text, { prettyErrors: true });
  const first = doc.errors[0];
  if (first) {
    const at = first.linePos?.[0];
    throw new InputError(`${path}: YAML ${first.code}${at ? ` at line ${at.line}, column ${at.col}` : ""}`);
  }
  try {
    return doc.toJS({ maxAliasCount: 100 });
  } catch {
    throw new InputError(`${path}: YAML could not be read`);
  }
}

/** Zod's issues as `field.path: code`, joined: the place and the kind of each failure, never its message or value. */
export function zodProblems(error: z.ZodError): string {
  return error.issues.map((issue) => `${issue.path.join(".") || "(top)"}: ${issue.code}`).join("; ");
}
