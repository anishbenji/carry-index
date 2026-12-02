import { crc32, inflateSync } from "node:zlib";

/**
 * The content checks for the site's raster icons (`favicon.ico` and `apple-touch-icon.png`). A PNG's text chunks
 * (`tEXt`, `zTXt`, `iTXt`), EXIF and other ancillary chunks could carry private text, compressed past the canary
 * scan, so an icon may hold only the three chunks that draw it (IHDR, one run of IDAT, IEND), at the reviewed size,
 * with nothing after IEND and nothing after the end of the compressed pixel data. Chunk layout and CRC: PNG
 * specification (W3C, third edition), sections 5 and 11.2. ICO layout: Microsoft's icon resource format, with PNG
 * images in place of bitmaps.
 */

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** What a PNG must be: its size, and whether it may carry an alpha channel. */
export interface PngShape {
  width: number;
  height: number;
  /** True: 8-bit RGB or RGBA (colour types 2 and 6). False: 8-bit RGB only, so the image is opaque. */
  alpha: boolean;
}

const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** Whether `bytes` is a PNG of exactly `shape` holding only IHDR, a run of IDAT chunks and IEND, every CRC correct. */
export function isPlainPng(bytes: Uint8Array, shape: PngShape): boolean {
  if (bytes.length < SIGNATURE.length || SIGNATURE.some((b, i) => bytes[i] !== b)) return false;
  const data = view(bytes);
  const idat: Uint8Array[] = [];
  let header: { width: number; height: number; colourType: number } | undefined;
  let at = SIGNATURE.length;
  let previous = "";
  while (at < bytes.length) {
    if (at + 12 > bytes.length) return false;
    const length = data.getUint32(at);
    if (length > bytes.length - at - 12) return false;
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    const body = bytes.subarray(at + 8, at + 8 + length);
    if (crc32(bytes.subarray(at + 4, at + 8 + length)) !== data.getUint32(at + 8 + length)) return false;
    at += 12 + length;
    if (type === "IHDR") {
      if (previous !== "" || length !== 13) return false;
      const ihdr = view(body);
      // Bit depth 8, compression 0, filter method 0, no interlacing.
      if (body[8] !== 8 || body[10] !== 0 || body[11] !== 0 || body[12] !== 0) return false;
      header = { width: ihdr.getUint32(0), height: ihdr.getUint32(4), colourType: body[9] ?? -1 };
    } else if (type === "IDAT") {
      if (previous !== "IHDR" && previous !== "IDAT") return false;
      idat.push(body);
    } else if (type === "IEND") {
      // IEND is empty and last: nothing may follow it.
      if (previous !== "IDAT" || length !== 0 || at !== bytes.length) return false;
    } else return false;
    previous = type;
  }
  if (previous !== "IEND" || header === undefined) return false;
  if (header.width !== shape.width || header.height !== shape.height) return false;
  const channels = header.colourType === 2 ? 3 : header.colourType === 6 && shape.alpha ? 4 : 0;
  if (channels === 0) return false;
  return pixelDataFits(idat, shape.width, shape.height, channels);
}

/**
 * Whether the concatenated IDAT data is one zlib stream that ends exactly at its last byte and inflates to exactly
 * one filter-type byte (0 to 4) plus `width * channels` bytes per row. The output is capped, so a stream that would
 * inflate past the expected size stops there.
 */
function pixelDataFits(idat: readonly Uint8Array[], width: number, height: number, channels: number): boolean {
  const stride = 1 + width * channels;
  const expected = height * stride;
  const stream = Buffer.concat(idat);
  let inflated: { buffer: Buffer; engine: { bytesWritten: number } };
  try {
    inflated = inflateSync(stream, { info: true, maxOutputLength: expected + 1 }) as unknown as typeof inflated;
  } catch {
    return false;
  }
  if (inflated.engine.bytesWritten !== stream.length || inflated.buffer.length !== expected) return false;
  for (let row = 0; row < height; row++) if ((inflated.buffer[row * stride] ?? 5) > 4) return false;
  return true;
}

/**
 * Whether `bytes` is an icon file (`favicon.ico`) holding exactly one PNG frame per entry of `sizes`, in that order,
 * each square at its size, 32 bits per pixel, the frames back to back after the directory with nothing after the
 * last.
 */
export function isPlainIco(bytes: Uint8Array, sizes: readonly number[]): boolean {
  const directory = 6 + 16 * sizes.length;
  if (bytes.length < directory) return false;
  const data = view(bytes);
  // Reserved 0, type 1 (icon), one entry per size.
  if (data.getUint16(0, true) !== 0 || data.getUint16(2, true) !== 1 || data.getUint16(4, true) !== sizes.length) {
    return false;
  }
  let next = directory;
  for (const [i, size] of sizes.entries()) {
    const at = 6 + 16 * i;
    // Width, height (a byte each, 0 meaning 256), no palette, reserved 0, one plane, 32 bits per pixel.
    const named = (byte: number) => (byte === 0 ? 256 : byte);
    if (named(data.getUint8(at)) !== size || named(data.getUint8(at + 1)) !== size) return false;
    if (data.getUint8(at + 2) !== 0 || data.getUint8(at + 3) !== 0) return false;
    if (data.getUint16(at + 4, true) !== 1 || data.getUint16(at + 6, true) !== 32) return false;
    const length = data.getUint32(at + 8, true);
    if (data.getUint32(at + 12, true) !== next || length > bytes.length - next) return false;
    if (!isPlainPng(bytes.subarray(next, next + length), { width: size, height: size, alpha: true })) return false;
    next += length;
  }
  return next === bytes.length;
}
