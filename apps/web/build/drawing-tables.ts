import type { DrawingInputs, DrawingMeasures } from "@cj/schema";
import { setKey } from "../src/drawing-sets.ts";

/** Which drawing set each bag shows, and what was measured in each set's drawings. */
export interface DrawingTables {
  /** Each set's folder under `drawings/`, by its key (`setKey`). */
  folders: Readonly<Record<string, string>>;
  /** What each folder's `measures.json` holds. */
  measures: Readonly<Record<string, DrawingMeasures>>;
}

/**
 * The tables from the export, whose list of declared drawings has those missing or not approved too, so that a lost set
 * still stops the build. Throws on a set whose drawings are in two folders and on a folder two sets name.
 */
export function drawingTables({ declared, measures }: Omit<DrawingInputs, "files">): DrawingTables {
  const folders: Record<string, string> = {};
  const owners = new Map<string, string>();
  for (const { slug, drawings } of declared)
    for (const row of drawings) {
      const key = setKey(slug, row);
      const folder = /^drawings\/([^/]+)\/sketch\/[^/]+$/.exec(row.file)?.[1];
      if (!folder) throw new Error(`${key}: ${row.file} is not in drawings/<set>/sketch`);
      const [known, owner] = [folders[key], owners.get(folder)];
      if (known !== undefined && known !== folder)
        throw new Error(`${key}: its drawings are in two folders, ${known} and ${folder}`);
      if (owner !== undefined && owner !== key) throw new Error(`drawings/${folder}: both ${owner} and ${key} name it`);
      folders[key] = folder;
      owners.set(folder, key);
    }
  return { folders, measures };
}
