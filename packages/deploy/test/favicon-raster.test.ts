/**
 * The raster icons' allow-list rows: `favicon.ico` (a 16 px and a 32 px PNG frame) and `apple-touch-icon.png`
 * (180 x 180, opaque). A PNG's compressed and ancillary chunks could carry private text past the canary scan, so
 * each row accepts only the chunks that draw the image, at the reviewed sizes. Rejection fixtures are synthetic,
 * built at test time.
 */
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { afterEach, describe, expect, test } from "vitest";
import { isPlainIco, isPlainPng } from "../src/icons.ts";
import type { Problem } from "../src/problems.ts";
import { seal } from "../src/seal.ts";
import { PUBLIC_SITE } from "../src/workers.ts";
import type { TempDir } from "./helpers.ts";
import { minimalSite } from "./helpers.ts";

const PUBLIC = join(import.meta.dirname, "../../../apps/web/public");
const SHIPPED_ICO = new Uint8Array(readFileSync(join(PUBLIC, "favicon.ico")));
const SHIPPED_APPLE = new Uint8Array(readFileSync(join(PUBLIC, "apple-touch-icon.png")));

const temps: TempDir[] = [];
const sealedDirs: string[] = [];
afterEach(() => {
  for (const dir of sealedDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  for (const t of temps.splice(0)) t.cleanup();
});

/** The problems sealing `files` beside a valid 404 page reports; `[]` means it sealed. */
async function problemsFor(files: Record<string, Uint8Array>): Promise<readonly Problem[]> {
  const site = minimalSite(files);
  temps.push(site);
  const result = await seal(site.root, PUBLIC_SITE);
  if (!result.ok) return result.problems;
  sealedDirs.push(result.bundle.dir);
  return [];
}

const concat = (...parts: Uint8Array[]): Uint8Array => new Uint8Array(Buffer.concat(parts));
const ascii = (text: string): Uint8Array => new TextEncoder().encode(text);

function u32(value: number): Uint8Array {
  const out = Buffer.alloc(4);
  out.writeUInt32BE(value);
  return out;
}

/** One PNG chunk: length, type, data and CRC (PNG specification, section 5.3). */
function chunk(type: string, data: Uint8Array = new Uint8Array()): Uint8Array {
  const body = concat(ascii(type), data);
  return concat(u32(data.length), body, u32(crc32(body)));
}

const SIGNATURE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** A synthetic all-zero PNG, `size` wide (and high unless `height` is given): 8-bit RGB (colour type 2) or RGBA (6), every row filter type 0. */
function png(
  size: number,
  options: { colourType?: 2 | 6; height?: number; extra?: Uint8Array; idat?: Uint8Array } = {},
): Uint8Array {
  const colourType = options.colourType ?? 2;
  const channels = colourType === 6 ? 4 : 3;
  const height = options.height ?? size;
  const ihdr = concat(u32(size), u32(height), new Uint8Array([8, colourType, 0, 0, 0]));
  const pixels = options.idat ?? deflateSync(new Uint8Array(height * (1 + size * channels)));
  return concat(
    SIGNATURE,
    chunk("IHDR", ihdr),
    options.extra ?? new Uint8Array(),
    chunk("IDAT", pixels),
    chunk("IEND"),
  );
}

/** `file` with `inserted` placed right after its IHDR chunk (8-byte signature, 25-byte IHDR). */
const afterIhdr = (file: Uint8Array, inserted: Uint8Array): Uint8Array =>
  concat(file.subarray(0, 33), inserted, file.subarray(33));

/** An ICO holding `frames` as PNG images, each entry naming `size` (ICO directory, Microsoft's format). */
function ico(frames: { size: number; png: Uint8Array }[], header?: { reserved?: number; type?: number }): Uint8Array {
  const head = Buffer.alloc(6 + 16 * frames.length);
  head.writeUInt16LE(header?.reserved ?? 0, 0);
  head.writeUInt16LE(header?.type ?? 1, 2);
  head.writeUInt16LE(frames.length, 4);
  let offset = head.length;
  frames.forEach((frame, i) => {
    const at = 6 + 16 * i;
    head.writeUInt8(frame.size, at);
    head.writeUInt8(frame.size, at + 1);
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(frame.png.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += frame.png.length;
  });
  return concat(head, ...frames.map((frame) => frame.png));
}

const icoOf = (sizes: number[], colourType: 2 | 6 = 6) =>
  ico(sizes.map((size) => ({ size, png: png(size, { colourType }) })));

/** Chunks that describe or annotate the image but do not draw it: text, dates, profiles, EXIF. */
const METADATA_CHUNKS: [string, Uint8Array][] = [
  ["tEXt", ascii("Comment\0synthetic note")],
  ["zTXt", concat(ascii("Comment\0\0"), deflateSync(ascii("synthetic note")))],
  ["iTXt", ascii("Comment\0\0\0\0\0synthetic note")],
  ["eXIf", ascii("MM\0*synthetic")],
  ["tIME", new Uint8Array([7, 234, 11, 30, 12, 0, 0])],
  ["pHYs", new Uint8Array([0, 0, 11, 19, 0, 0, 11, 19, 1])],
  ["iCCP", concat(ascii("synthetic\0\0"), deflateSync(ascii("profile")))],
];

describe("apple-touch-icon.png: a 180 x 180 opaque PNG holding only IHDR, IDAT and IEND, pinned to reviewed bytes", () => {
  const path = "apple-touch-icon.png";
  const shape = { width: 180, height: 180, alpha: false };

  test("the shipped file seals", async () => {
    expect(isPlainPng(SHIPPED_APPLE, shape)).toBe(true);
    expect(await problemsFor({ [path]: SHIPPED_APPLE })).toEqual([]);
  });

  test("a synthetic 180 x 180 RGB PNG passes the format check but fails the gate's reviewed-byte pin", async () => {
    const valid = png(180);
    expect(isPlainPng(valid, shape)).toBe(true);
    expect(await problemsFor({ [path]: valid })).toEqual([{ path, rule: "bad-content" }]);
  });

  test("a one-byte change to the shipped file fails with rule bad-content", async () => {
    const tampered = Uint8Array.from(SHIPPED_APPLE);
    tampered.set([(tampered.at(-1) ?? 0) ^ 0xff], tampered.length - 1);
    expect(await problemsFor({ [path]: tampered })).toEqual([{ path, rule: "bad-content" }]);
  });

  test.each(METADATA_CHUNKS)(
    "the shipped file with a %s chunk fails format check and seals bad-content",
    async (type, data) => {
      const tagged = afterIhdr(SHIPPED_APPLE, chunk(type, data));
      expect(isPlainPng(tagged, shape)).toBe(false);
      expect(await problemsFor({ [path]: tagged })).toEqual([{ path, rule: "bad-content" }]);
    },
  );

  test.each([
    ["a different size (192 x 192)", png(192)],
    ["a different size (180 x 179)", png(180, { height: 179 })],
    ["an alpha channel (colour type 6)", png(180, { colourType: 6 })],
    ["bytes after IEND", concat(SHIPPED_APPLE, ascii("synthetic"))],
    ["a tEXt chunk after IEND", concat(SHIPPED_APPLE, chunk("tEXt", ascii("Comment\0synthetic note")))],
    ["a second IEND", concat(SHIPPED_APPLE, chunk("IEND"))],
    ["a broken chunk CRC", SHIPPED_APPLE.slice().fill(0, 29, 33)],
    ["no IEND", SHIPPED_APPLE.subarray(0, SHIPPED_APPLE.length - 12)],
    ["a truncated chunk", SHIPPED_APPLE.subarray(0, 60)],
    [
      "text after the end of the compressed pixel data",
      png(180, { idat: concat(deflateSync(new Uint8Array(180 * 541)), ascii("synthetic")) }),
    ],
    ["too little pixel data", png(180, { idat: deflateSync(new Uint8Array(180 * 541 - 1)) })],
    ["too much pixel data", png(180, { idat: deflateSync(new Uint8Array(180 * 541 + 1)) })],
    ["an unknown row filter type", png(180, { idat: deflateSync(new Uint8Array(180 * 541).fill(9, 0, 1)) })],
    ["a palette chunk", afterIhdr(png(180), chunk("PLTE", new Uint8Array(3)))],
    ["the PNG signature only", SIGNATURE],
    ["SVG text", ascii('<svg xmlns="http://www.w3.org/2000/svg"/>')],
  ])("a file with %s fails format check and seals bad-content", async (_name, bytes) => {
    expect(isPlainPng(bytes, shape)).toBe(false);
    expect(await problemsFor({ [path]: bytes })).toEqual([{ path, rule: "bad-content" }]);
  });
});

describe("favicon.ico: a 16 px and a 32 px PNG frame holding only IHDR, IDAT and IEND, pinned to reviewed bytes", () => {
  const path = "favicon.ico";

  test("the shipped file seals", async () => {
    expect(isPlainIco(SHIPPED_ICO, [16, 32])).toBe(true);
    expect(await problemsFor({ [path]: SHIPPED_ICO })).toEqual([]);
  });

  test.each([
    ["RGBA", 6],
    ["RGB", 2],
  ] as const)(
    "a synthetic ICO with %s frames passes the format check but fails the gate's reviewed-byte pin",
    async (_name, colourType) => {
      const valid = icoOf([16, 32], colourType);
      expect(isPlainIco(valid, [16, 32])).toBe(true);
      expect(await problemsFor({ [path]: valid })).toEqual([{ path, rule: "bad-content" }]);
    },
  );

  test("a one-byte change to the shipped file fails with rule bad-content", async () => {
    const tampered = Uint8Array.from(SHIPPED_ICO);
    tampered.set([(tampered.at(-1) ?? 0) ^ 0xff], tampered.length - 1);
    expect(await problemsFor({ [path]: tampered })).toEqual([{ path, rule: "bad-content" }]);
  });

  test.each(METADATA_CHUNKS)("a frame with a %s chunk fails format check and seals bad-content", async (type, data) => {
    const tagged = afterIhdr(png(32, { colourType: 6 }), chunk(type, data));
    const file = ico([
      { size: 16, png: png(16, { colourType: 6 }) },
      { size: 32, png: tagged },
    ]);
    expect(isPlainIco(file, [16, 32])).toBe(false);
    expect(await problemsFor({ [path]: file })).toEqual([{ path, rule: "bad-content" }]);
  });

  test.each([
    ["an extra 48 px frame", icoOf([16, 32, 48])],
    ["a second 32 px frame", icoOf([16, 32, 32])],
    ["one frame only", icoOf([32])],
    ["the frames in the other order", icoOf([32, 16])],
    ["a 24 px frame in place of the 16 px one", icoOf([24, 32])],
    [
      "an entry that names 16 px over a 32 px image",
      ico([
        { size: 16, png: png(32, { colourType: 6 }) },
        { size: 32, png: png(32, { colourType: 6 }) },
      ]),
    ],
    ["bytes after the last frame", concat(SHIPPED_ICO, ascii("synthetic"))],
    [
      "a gap between the frames",
      (() => {
        const a = png(16, { colourType: 6 });
        const b = png(32, { colourType: 6 });
        const file = Buffer.from(
          ico([
            { size: 16, png: concat(a, ascii("synthetic")) },
            { size: 32, png: b },
          ]),
        );
        file.writeUInt32LE(a.length, 6 + 8);
        return new Uint8Array(file);
      })(),
    ],
    [
      "a frame that is not a PNG (a bitmap header)",
      ico([
        { size: 16, png: new Uint8Array(40).fill(40, 0, 1) },
        { size: 32, png: png(32, { colourType: 6 }) },
      ]),
    ],
    [
      "a cursor type (2) in the header",
      ico(
        [
          { size: 16, png: png(16, { colourType: 6 }) },
          { size: 32, png: png(32, { colourType: 6 }) },
        ],
        { type: 2 },
      ),
    ],
    [
      "a non-zero reserved header field",
      ico(
        [
          { size: 16, png: png(16, { colourType: 6 }) },
          { size: 32, png: png(32, { colourType: 6 }) },
        ],
        { reserved: 1 },
      ),
    ],
    ["a truncated directory", SHIPPED_ICO.subarray(0, 20)],
    ["a PNG in place of the ICO", png(32, { colourType: 6 })],
  ])("a file with %s fails format check and seals bad-content", async (_name, bytes) => {
    expect(isPlainIco(bytes, [16, 32])).toBe(false);
    expect(await problemsFor({ [path]: bytes })).toEqual([{ path, rule: "bad-content" }]);
  });
});

describe("the raster icon rows match only the site root", () => {
  test.each(["icons/favicon.ico", "icons/apple-touch-icon.png", "apple-touch-icon-precomposed.png", "favicon.png"])(
    "%s matches no row",
    async (path) => {
      expect(await problemsFor({ [path]: png(180) })).toEqual([{ path, rule: "no-matching-row" }]);
    },
  );
});
