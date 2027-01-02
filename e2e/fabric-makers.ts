import { readInput } from "../packages/pipeline/src/catalogue.ts";
import { readYaml } from "../packages/pipeline/src/input-errors.ts";

interface BagRecord {
  model: { id: string; brand: string; collab?: string };
  variants: { id: string; fabric?: { shell?: string[] } }[];
}

/** The maker of each version made in one shell fabric that its maker calls its own, by the bag and the version. */
function readMakers(): ReadonlyMap<string, string> {
  const input = readInput(process.cwd());
  const brands = readYaml("brands", input.brands) as Record<string, { name: string }>;
  const materials = readYaml("materials", input.materials) as Record<string, { maker?: string }>;
  return new Map(
    input.models.flatMap(({ path, text }) => {
      const { model, variants } = readYaml(path, text) as BagRecord;
      const names = [model.brand, model.collab].flatMap((id) => (id && brands[id]?.name) || []);
      return variants.flatMap(({ id, fabric }) => {
        const [shell = "", second] = fabric?.shell ?? [];
        // The record's words, such as "Example Maker; mill not stated" or "Example Maker brand".
        const [stated = ""] = materials[shell]?.maker?.split(";") ?? [];
        const own = names.find((name) => stated === name || stated === `${name} brand`);
        return own && !second ? [[`${model.id}/${id}`, own] as const] : [];
      });
    }),
  );
}

let makers: ReadonlyMap<string, string> | undefined;

/**
 * The maker whose own fabric a version's one shell fabric is. Read from the records and not from the export, which the
 * bag pages are built from too: a maker the export lost would be missing from the page and the expected link alike.
 */
export function fabricMaker(bag: string, version: string): string | undefined {
  makers ??= readMakers();
  return makers.get(`${bag}/${version}`);
}
