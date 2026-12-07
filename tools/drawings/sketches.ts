import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { MAX_DRAWING_BYTES } from "../../apps/web/build/drawings.ts";
import { EXTRA_VIEWS, VIEWS } from "../../apps/web/src/drawings.ts";

/** The views the site serves; a set must have all four. */
export const SERVED_VIEWS = [...VIEWS, ...EXTRA_VIEWS] as const;
/** Kept with the set when the handoff has them, never served: a fifth view, and the sheet of all views (""). */
export const UNSERVED_VIEWS = ["open", "interior", ""] as const;

export const sketchName = (set: string, view: string): string => `${set}-sketch${view && `-${view}`}.svg`;

/** The file's text, or undefined when there is none. Throws, before reading, on a file larger than the build takes. */
export function readSketch(folder: string, name: string): string | undefined {
  const path = join(folder, name);
  if (!existsSync(path)) return undefined;
  if (statSync(path).size > MAX_DRAWING_BYTES) throw new Error(`${name}: larger than ${MAX_DRAWING_BYTES} bytes`);
  return readFileSync(path, "utf8");
}

/** The command line's set id and folder, then any further arguments. The id becomes a path, so it must be a plain name. */
export function setArguments(args: readonly string[], usage: string): { set: string; folder: string; rest: string[] } {
  const [set, folder, ...rest] = args;
  if (!set || !folder || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(set)) throw new Error(`usage: bun tools/drawings/${usage}`);
  return { set, folder, rest };
}
