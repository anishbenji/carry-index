import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";

const broken = vi.hoisted(() => ({ gzip: false }));
vi.mock("node:zlib", async (original) => {
  const zlib = await original<typeof import("node:zlib")>();
  const gzip = (bytes: Uint8Array, options: object, done: (error: Error | null, result: Buffer) => void) =>
    broken.gzip ? done(new Error("gzip stopped"), Buffer.alloc(0)) : zlib.gzip(bytes, options, done);
  return { ...zlib, gzip };
});

const { brotliSize, gzipSize, measuredTogether } = await import("../src/compressed-sizes.ts");

/** A text no other test measures, so no size is known before it is asked for. */
let texts = 0;
const text = () => {
  texts += 1;
  return Array.from({ length: 400 }, (_, i) => `piece ${texts} line ${(i * 7919) % 997} é`).join("\n");
};
const gzipped = (t: string, level: number) => gzipSync(t, { level }).length;
const brotlied = (t: string, quality: number) =>
  brotliCompressSync(t, { params: { [constants.BROTLI_PARAM_QUALITY]: quality } }).length;

afterEach(() => {
  broken.gzip = false;
});

describe("measuredTogether", () => {
  it("gives the size zlib gives for the same bytes, encoding and level", async () => {
    const t = text();
    const all = () => [gzipSize(t, 8), gzipSize(t, 9), brotliSize(t, 4), brotliSize(Buffer.from(t), 11)];
    const expected = [gzipped(t, 8), gzipped(t, 9), brotlied(t, 4), brotlied(t, 11)];
    expect(all()).toEqual(expected);
    expect(await measuredTogether(all)).toEqual(expected);
  });

  it("judges by the real sizes, never by the zeros of the first run", async () => {
    const t = text();
    const limit = gzipped(t, 9) - 1;
    expect(await measuredTogether(() => gzipSize(t, 9) <= limit)).toBe(false);
  });

  it("measures a piece that only the second run asks for", async () => {
    const [first, second] = [text(), text()];
    const sizes = await measuredTogether(() => {
      const size = gzipSize(first, 9);
      return size === 0 ? [size] : [size, brotliSize(second, 11)];
    });
    expect(sizes).toEqual([gzipped(first, 9), brotlied(second, 11)]);
  });

  it("rejects when a piece cannot be compressed", async () => {
    const t = text();
    broken.gzip = true;
    await expect(measuredTogether(() => gzipSize(t, 9))).rejects.toThrow("gzip stopped");
  });

  it("rejects when the check itself throws, and leaves later sizes real", async () => {
    const t = text();
    const stops = () => {
      throw new Error("check stopped");
    };
    await expect(measuredTogether(stops)).rejects.toThrow("check stopped");
    expect(gzipSize(t, 9)).toBe(gzipped(t, 9));
  });
});
