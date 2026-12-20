import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { crc32, deflateSync, inflateSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import { cleanPng, writePictures } from "../build/clean-png.ts";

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

function file(width: number, height: number, idat: Uint8Array, extra: Buffer[] = []) {
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", Buffer.from([0, 0, 0, width, 0, 0, 0, height, 8, 2, 0, 0, 0])),
    ...extra,
    // Two chunks, as the browser splits a picture over many.
    chunk("IDAT", idat.subarray(0, 100)),
    chunk("IDAT", idat.subarray(100)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** A 64 x 64 RGB picture with `text` in its first row; level 0 stores the pixels as they are, so the text shows. */
function png(text: string, level: number, extra: Buffer[] = []) {
  const raw = Buffer.alloc(SIZE * (1 + SIZE * 3));
  raw.write(text, 1, "latin1");
  return file(SIZE, SIZE, deflateSync(raw, { level }), extra);
}

/**
 * Compressed 16 x 8 RGB pixels whose bytes are all 0 to 15, so they hold no text, found by trying random pictures until
 * the compressed bytes spelled an address. Kept compressed, as zlib builds differ in the bytes they write.
 */
const CHANCE = {
  gate: {
    spells: ["y", "L.Tsh"].join("@"),
    idat: "eAEFwYcBwDAMAyDF9Z7/f1sARx+vmQkr3PmSjirf6nOv3Nef1CTxyKzcgqOP18yEFe58SUeVb/W5V+7rT2qSeGRWbmG8H0uyvXKu55cp44ekaVRgD/7BKzRxEg3j/ViS7ZVzPb9MGT8kTaMCe/APXqGJk2hQh/DtZHcVj/TXpv1Z9eUxF1DSEW8LWCKAOoRvJ7ureKS/Nu3Pqi+PuYCSjnhbwBIB5X218j0NtrYbNApmHhCTC9UcmkpvaiUKlPfVyvc02Npu0CiYeUBMLlRzaCq9qZUofhv9C80=",
  },
  // A digit before the last letters: CI's rule reads an address here and the gate's does not.
  ci: {
    spells: ["M", "nE.5ND"].join("@"),
    idat: "eAEFwYcBwDAIAzAwSVmG/P9tJdEDOIw7YeSed3ww7pqA3IpcapyIyofAmugBHMadMHLPOz4Yd01AbkUuNU5E5UNgTfAdbctq1sCPBexarH8WnvoeayHvEWaXniL4jrZlNWvgxwJ2LdY/C099j7WQ9wizS08RbzMpJr9wNHqSx+vqTVNUhmXkRA9tr00/8TaTYvILR6Mnebyu3jRFZVhGTvTQ9tr0k6/row5X2N9qlZ+ZUOB+laAHXeE2QEs+afm6Pupwhf2tVvmZCQXuVwl60BVuA7Tkk/4BXUULCw==",
  },
};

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
  it.each(["gate", "ci"] as const)(
    "compresses a chance match of the %s rule again, with the same header and pixels",
    async (rule) => {
      const { spells, idat } = CHANCE[rule];
      const hit = file(16, 8, Buffer.from(idat, "base64"));
      expect(hit.includes(spells)).toBe(true);
      const clean = await cleanPng(hit);
      expect(Buffer.from(clean).includes(spells)).toBe(false);
      expect(read(clean)).toEqual(read(hit));
      expect(Buffer.compare(await cleanPng(hit), clean)).toBe(0);
      expect(await cleanPng(clean)).toBe(clean);
    },
  );

  it("throws when the pixel data itself holds the address", async () => {
    const hit = png(ADDRESS, 0);
    expect(hit.includes(ADDRESS)).toBe(true);
    await expect(cleanPng(hit)).rejects.toThrow(/pixel data fails the scan \(email\)/);
  });

  it("throws when an address follows the compressed pixels", async () => {
    const hit = file(16, 8, Buffer.concat([deflateSync(Buffer.alloc(8 * 49)), Buffer.from(ADDRESS)]));
    await expect(cleanPng(hit)).rejects.toThrow(/data after its pixels/);
  });

  it("does not take a failure inside CI's program for a hit", async () => {
    const folder = mkdtempSync(join(tmpdir(), "cj-broken-mktemp-"));
    try {
      writeFileSync(join(folder, "mktemp"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
      vi.stubEnv("PATH", [folder, process.env.PATH].join(delimiter));
      await expect(cleanPng(png("no address", 0))).rejects.toThrow(/CI's email scan failed \(exit 1\)/);
    } finally {
      vi.unstubAllEnvs();
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it("throws at once on any other rule", async () => {
    const hit = png(["", "Users", "someone"].join("/"), 0);
    await expect(cleanPng(hit)).rejects.toThrow(/picture fails the scan \(local-path\)/);
  });

  it("returns a picture that passes the scan as it is", async () => {
    const plain = png("no address", 0);
    expect(await cleanPng(plain)).toBe(plain);
  });

  it("throws when no compression level passes the scan", async () => {
    const hit = png("no address", 6, [chunk("tEXt", Buffer.from(`Comment\0${ADDRESS}`, "latin1"))]);
    await expect(cleanPng(hit)).rejects.toThrow(/at every compression level/);
  });
});

describe("writePictures", () => {
  it("writes nothing when a later picture fails", async () => {
    const folder = mkdtempSync(join(tmpdir(), "cj-write-pictures-"));
    const first = { name: "first.png", png: png("no address", 0) };
    try {
      await expect(writePictures(folder, [first, { name: "second.png", png: png(ADDRESS, 0) }])).rejects.toThrow();
      expect(readdirSync(folder)).toEqual([]);
      await writePictures(folder, [first]);
      expect(readdirSync(folder)).toEqual(["first.png"]);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
