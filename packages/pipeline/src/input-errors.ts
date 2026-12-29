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
 * A `readYaml` that parses each text once and then hands back the same document, for an export that checks a file
 * against two schemas: parsing is most of the export's time and grows with every bag. Callers must not change it.
 */
export function readYamlOnce(): typeof readYaml {
  const documents = new Map<string, unknown>();
  return (path, text) => {
    if (!documents.has(text)) documents.set(text, readYaml(path, text));
    return documents.get(text);
  };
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
 * The entry a keyed file (a record) holds under `key`, or undefined: only the file's own keys count, so an id such as
 * `constructor` never finds a property every object inherits.
 */
export const entryOf = <T>(file: Readonly<Record<string, T>>, key: string): T | undefined =>
  Object.hasOwn(file, key) ? file[key] : undefined;

/** A key of a keyed file (a record), by its length only: the key is the file's data, not the schema's (35 r14). */
export const keyByLength = (key: PropertyKey): string => `(a key of ${String(key).length} characters)`;

type Schema = z.core.$ZodType;
/** The parts of a Zod definition the walk reads; each is present only on the kinds that have it. */
interface Def {
  type: string;
  innerType?: Schema;
  in?: Schema;
  out?: Schema;
  options?: readonly Schema[];
  left?: Schema;
  right?: Schema;
  shape?: Readonly<Record<string, Schema>>;
  catchall?: Schema;
  element?: Schema;
  items?: readonly Schema[];
  rest?: Schema | null;
  valueType?: Schema;
}
const defOf = (schema: Schema): Def => schema._zod.def as unknown as Def;

/** The schemas `schema` may stand for at one place, its wrappers (optional, default, pipe, union and the rest) seen through. */
function unwrapped(schema: Schema, out: Schema[], seen: Set<Schema>): Schema[] {
  if (seen.has(schema)) return out;
  seen.add(schema);
  const def = defOf(schema);
  const inner = [def.innerType, def.in, def.out, def.left, def.right, ...(def.options ?? [])];
  // A lazy schema is read as Zod parsed it (its cached inner schema), never by calling its getter again; a set's
  // members are reported without an index, so the set stands for its member schema at the same place.
  if (def.type === "lazy") inner.push((schema._zod as { innerType?: Schema }).innerType);
  if (def.type === "set") inner.push(def.valueType);
  if (!inner.some((s) => s !== undefined)) out.push(schema);
  for (const s of inner) if (s) unwrapped(s, out, seen);
  return out;
}
const all = (schemas: readonly (Schema | null | undefined)[]): Schema[] => {
  const out: Schema[] = [];
  const seen = new Set<Schema>();
  for (const s of schemas) if (s) unwrapped(s, out, seen);
  return out;
};

/**
 * One path segment as printed, and the schemas at the next place: a field name the schema defines and a list index
 * are printed; a record key (or a key a catch-all admits) is the file's own text, so it is shown by its length, even
 * when it is a valid id or looks like a field name; anything the schema does not account for is shown by its length.
 */
function step(schemas: readonly Schema[], part: PropertyKey): { shown: string; next: Schema[] } {
  let dynamic = false;
  let fixed = false;
  const next: (Schema | null | undefined)[] = [];
  for (const schema of schemas) {
    const def = defOf(schema);
    if (def.type === "record" || def.type === "map") {
      dynamic = true;
      next.push(def.valueType);
    } else if (def.type === "object" && typeof part === "string") {
      if (def.shape && Object.hasOwn(def.shape, part)) {
        fixed = true;
        next.push(def.shape[part]);
      } else if (def.catchall) {
        dynamic = true;
        next.push(def.catchall);
      }
    } else if (typeof part === "number" && (def.type === "array" || def.type === "tuple")) {
      fixed = true;
      next.push(def.type === "array" ? def.element : (def.items?.[part] ?? def.rest));
    }
  }
  const plain = typeof part === "number" || (typeof part === "string" && part.length <= 120 && PLAIN.test(part));
  return { shown: fixed && !dynamic && plain ? String(part) : keyByLength(part), next: all(next) };
}

/**
 * Zod's issues as `field.path: code`, joined: the place and the kind of each failure, never its message or value. The
 * path is read against `schema`, the schema that failed: only the field names it defines and list indices are
 * printed; every record key is shown by its length (35 r14, P1), whatever the issue's code and however plain the key,
 * as is any segment the schema does not account for or that is not a plain name (35 r10). The last segment of an
 * `invalid_key` issue is the refused key, so it is always shown by its length too (35 r11). Zod lists an unknown
 * object key under `keys`, which is never printed, not in the path.
 */
export function zodProblems(error: z.ZodError, schema: Schema): string {
  const place = (issue: z.core.$ZodIssue): string[] => {
    let at = all([schema]);
    const parts = issue.path.map((part) => {
      const { shown, next } = step(at, part);
      at = next;
      return shown;
    });
    if (issue.code === "invalid_key" && parts.length > 0)
      parts[parts.length - 1] = keyByLength(issue.path.at(-1) ?? "");
    return parts;
  };
  return error.issues.map((issue) => `${place(issue).join(".") || "(top)"}: ${issue.code}`).join("; ");
}
