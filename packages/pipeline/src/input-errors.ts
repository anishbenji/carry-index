import { parseDocument } from "yaml";
import { z } from "zod";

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

/**
 * A plain name: a field name (`productUrl`, `dims_cm`: a lower-case first letter, no hyphen) or an id (lower-case
 * kebab-case). Only such a path segment is printed (35 r10).
 */
const PLAIN = /^(?:[a-z][A-Za-z0-9_]*|[a-z0-9]+(?:-[a-z0-9]+)*)$/;

/**
 * Every id in the data (a model, build, maker, material, source, claim or statement id, and the keys of the keyed
 * files): lowercase kebab-case, at most 120 characters, checked when the file is parsed, so a message that names an
 * id names a checked one (35 r10).
 */
export const idSchema = z
  .string()
  .max(120)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);

/**
 * Zod's issues as `field.path: code`, joined: the place and the kind of each failure, never its message or value. A
 * path segment that is not an index or a plain name is shown by its length only (35 r10). The last segment of an
 * `invalid_key` issue is the refused record key, which holds whatever the file had, so it is always shown by its
 * length, even when it looks like a field name (35 r11). It is the only issue that puts an unchecked key in a path:
 * Zod reports a refused key without checking its value, and lists an unknown object key under `keys`, which is never
 * printed, not in the path.
 */
export function zodProblems(error: z.ZodError): string {
  const byLength = (part: PropertyKey) => `(a key of ${String(part).length} characters)`;
  const segment = (part: PropertyKey): string =>
    typeof part === "number" || (typeof part === "string" && part.length <= 120 && PLAIN.test(part))
      ? String(part)
      : byLength(part);
  const place = (issue: z.core.$ZodIssue): string[] => {
    const parts = issue.path.map(segment);
    if (issue.code === "invalid_key" && parts.length > 0) parts[parts.length - 1] = byLength(issue.path.at(-1) ?? "");
    return parts;
  };
  return error.issues.map((issue) => `${place(issue).join(".") || "(top)"}: ${issue.code}`).join("; ");
}
