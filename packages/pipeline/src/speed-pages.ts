import type { SpeedPages } from "@cj/schema";
import { inputReader } from "../../deploy/src/repo-read.ts";
import { speedPagesSchema } from "../../schema/src/speed-pages.ts";
import { InputError, readYaml, zodProblems } from "./input-errors.ts";

export const SPEED_PAGES_FILE = "data/speed-pages.json";

/** The pages `data/speed-pages.json` names. Throws an `InputError` naming the file and the field, never the text. */
export function readSpeedPages(root: string): SpeedPages {
  const text = inputReader(root, "data").read(SPEED_PAGES_FILE.slice("data/".length));
  // JSON is YAML too, and unlike `JSON.parse` this refuses a key given twice.
  const parsed = speedPagesSchema.safeParse(readYaml(SPEED_PAGES_FILE, text));
  if (!parsed.success) throw new InputError(`${SPEED_PAGES_FILE}: ${zodProblems(parsed.error, speedPagesSchema)}`);
  return parsed.data;
}
