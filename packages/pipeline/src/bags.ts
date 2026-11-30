import type { Bag } from "@cj/schema";
import { bagSchema } from "@cj/schema";
import { InputError, readYaml, zodProblems } from "./input-errors.ts";

/** Parses a YAML list of bags and validates every entry against the schema, failing on the first bad one. */
export function readBags(text: string): Bag[] {
  const doc = readYaml("bags", text);
  if (!Array.isArray(doc)) throw new InputError("bags: expected a YAML list of bags");
  return doc.map((entry, index) => {
    const result = bagSchema.safeParse(entry);
    if (!result.success) throw new InputError(`bag ${index}: ${zodProblems(result.error, bagSchema)}`);
    return result.data;
  });
}
