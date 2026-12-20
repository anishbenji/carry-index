import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32, deflateSync, inflateSync } from "node:zlib";
import { scanBundle } from "../../../packages/deploy/src/canary.ts";

/** Tried in this order, so the same picture always gets the same bytes. */
const LEVELS = [9, 8, 7, 6, 5, 4, 3, 2, 1];

/** The rules of the deploy gate's byte scan that `png` breaks, read through the gate's own entry point. */
async function broken(png: Uint8Array): Promise<string[]> {
  const folder = mkdtempSync(join(tmpdir(), "cj-sharing-scan-"));
  try {
    writeFileSync(join(folder, "picture.png"), png);
    return (await scanBundle(folder)).map(({ rule }) => rule);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

function chunk(type: string, body: Uint8Array): Buffer {
  const typed = Buffer.concat([Buffer.from(type, "latin1"), body]);
  const out = Buffer.alloc(typed.length + 8);
  out.writeUInt32BE(body.length);
  typed.copy(out, 4);
  out.writeUInt32BE(crc32(typed), typed.length + 4);
  return out;
}

/**
 * Compressed pixels can spell an address by chance, which stops the deploy. Such a picture has the same pixel data
 * compressed again until the gate's scan passes; a picture that passes keeps its bytes. Only the pixel data changes,
 * so a hit anywhere else in the file throws.
 */
export async function cleanPng(png: Uint8Array): Promise<Uint8Array> {
  const rules = await broken(png);
  if (!rules.length) return png;
  const bytes = Buffer.from(png);
  const before = [bytes.subarray(0, 8)];
  const pixels: Buffer[] = [];
  const after: Buffer[] = [];
  for (let at = 8; at < bytes.length; ) {
    const end = at + 12 + bytes.readUInt32BE(at);
    if (bytes.toString("latin1", at + 4, at + 8) === "IDAT") pixels.push(bytes.subarray(at + 8, end - 4));
    else (pixels.length ? after : before).push(bytes.subarray(at, end));
    at = end;
  }
  const raw = inflateSync(Buffer.concat(pixels));
  for (const level of LEVELS) {
    const again = Buffer.concat([...before, chunk("IDAT", deflateSync(raw, { level })), ...after]);
    if (!(await broken(again)).length) return again;
  }
  throw new Error(`the picture fails the deploy gate's scan (${rules.join(", ")}) at every compression level`);
}
