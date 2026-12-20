import { crc32, deflateSync, inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { cleanPng } from "../build/clean-png.ts";

// Joined at run time: the repository's own email scan reads this file.
const ADDRESS = ["someone", "example.com"].join("@");
const SIZE = 64;

function chunk(type: string, body: Uint8Array) {
  const typed = Buffer.concat([Buffer.from(type), body]);
  const ends = Buffer.alloc(8);
  ends.writeUInt32BE(body.length, 0);
  ends.writeUInt32BE(crc32(typed), 4);
  return Buffer.concat([ends.subarray(0, 4), typed, ends.subarray(4)]);
}

/** A 64 x 64 RGB picture with `text` in its first row; level 0 stores the pixels as they are, so the text shows. */
function png(text: string, level: number, extra: Buffer[] = []) {
  const raw = Buffer.alloc(SIZE * (1 + SIZE * 3));
  raw.write(text, 1, "latin1");
  const header = Buffer.from([0, 0, 0, SIZE, 0, 0, 0, SIZE, 8, 2, 0, 0, 0]);
  const data = deflateSync(raw, { level });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    ...extra,
    // Two chunks, as the browser splits a picture over many.
    chunk("IDAT", data.subarray(0, 1000)),
    chunk("IDAT", data.subarray(1000)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function read(bytes: Uint8Array) {
  const file = Buffer.from(bytes);
  const idat: Buffer[] = [];
  const others: string[] = [];
  for (let at = 8; at < file.length; ) {
    const end = at + 12 + file.readUInt32BE(at);
    expect(file.readUInt32BE(end - 4)).toBe(crc32(file.subarray(at + 4, end - 4)));
    if (file.toString("latin1", at + 4, at + 8) === "IDAT") idat.push(file.subarray(at + 8, end - 4));
    else others.push(file.toString("hex", at, end));
    at = end;
  }
  return { signature: file.toString("hex", 0, 8), others, pixels: inflateSync(Buffer.concat(idat)).toString("hex") };
}

describe("cleanPng", () => {
  it("compresses a picture whose bytes spell an address again, with the same header and pixels", async () => {
    const hit = png(ADDRESS, 0);
    expect(hit.includes(ADDRESS)).toBe(true);
    const clean = await cleanPng(hit);
    expect(Buffer.from(clean).includes(ADDRESS)).toBe(false);
    expect(read(clean)).toEqual(read(hit));
    expect(Buffer.compare(await cleanPng(hit), clean)).toBe(0);
    expect(await cleanPng(clean)).toBe(clean);
  });

  it("returns a picture that passes the scan as it is", async () => {
    const plain = png("no address", 0);
    expect(await cleanPng(plain)).toBe(plain);
  });

  it("throws when no compression level passes the scan", async () => {
    const hit = png("no address", 6, [chunk("tEXt", Buffer.from(`Comment\0${ADDRESS}`, "latin1"))]);
    await expect(cleanPng(hit)).rejects.toThrow(/deploy gate's scan \(email\)/);
  });
});
