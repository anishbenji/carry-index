import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { readPhotos } from "../packages/pipeline/src/catalogue.ts";

/** The local server has no photo Worker. Supply only the validated catalogue paths in its disposable copy. */
export async function addPhotoAssets(root: string, site: string): Promise<void> {
  const photos = readPhotos(root);
  if (!photos.length) return;
  // Use the encoder installed with Wrangler's local runtime. Bun.Image cannot encode AVIF on Linux.
  const wrangler = createRequire(createRequire(import.meta.url).resolve("wrangler"));
  const sharp = createRequire(wrangler.resolve("miniflare"))("sharp") as (options: {
    create: { width: number; height: number; channels: 3; background: string };
  }) => { toFormat(format: string): { toBuffer(): Promise<Buffer> } };
  const images = new Map<string, Buffer>();
  for (const { path } of photos) {
    const match = /-(\d+)\.(avif|webp)$/.exec(path);
    if (!match?.[2]) throw Error(`Unexpected catalogue photo path: ${path}`);
    const id = match[0];
    const dimension = match[1];
    const format = match[2];
    const width = Number(dimension);
    let bytes = images.get(id);
    if (!bytes) {
      bytes = await sharp({ create: { width, height: width, channels: 3, background: "#d7dce2" } })
        .toFormat(format)
        .toBuffer();
      images.set(id, bytes);
    }
    const file = join(site, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, bytes);
  }
}
