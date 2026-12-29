import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { prepareDrawing } from "../../../tools/drawings/prepare.ts";
import type { PreparedRow } from "../build/prepared-drawings.ts";
import { digest, PREPARED_ROWS, readRows, writeRows } from "../build/prepared-drawings.ts";

const prepared = new Map<string, ReturnType<typeof prepareDrawing>>();

/** Does to the made-up drawings under `repo` what an import does to real ones. A drawing already prepared stays. */
export function prepareFixtures(repo: string): void {
  for (const set of readdirSync(join(repo, "drawings"))) {
    const folder = join(repo, "drawings", set, "sketch");
    if (!existsSync(folder)) continue;
    const rowsFile = join(folder, PREPARED_ROWS);
    const old = existsSync(rowsFile) ? readRows(set, readFileSync(rowsFile, "utf8")) : {};
    const rows: Record<string, PreparedRow> = {};
    for (const name of readdirSync(folder).filter((file) => file.endsWith(".svg"))) {
      const text = readFileSync(join(folder, name), "utf8");
      const kept = old[name];
      if (kept?.file === digest(text)) {
        rows[name] = kept;
        continue;
      }
      const drawing = prepared.get(text) ?? prepareDrawing(text);
      prepared.set(text, drawing);
      writeFileSync(join(folder, name), drawing.text);
      rows[name] = drawing.row;
    }
    writeFileSync(rowsFile, writeRows(rows));
  }
}
