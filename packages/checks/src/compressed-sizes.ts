import { createHash } from "node:crypto";
import { availableParallelism } from "node:os";
import { promisify } from "node:util";
import { brotliCompress, brotliCompressSync, constants, gzip, gzipSync } from "node:zlib";

/**
 * How many bytes a text takes once compressed. Compressing is nearly all the size check's work, and the same piece is
 * asked for many times, so `measuredTogether` compresses each different piece once, on all the machine's cores.
 */

type Bytes = Uint8Array | string;
type Compress = (bytes: Bytes) => Promise<Uint8Array>;

const sizes = new Map<string, number>();
/** The pieces asked for so far, while `measuredTogether` makes its list; undefined at any other time. */
let list: Map<string, () => Promise<Uint8Array>> | undefined;

function sizeOf(name: string, bytes: Bytes, now: (bytes: Bytes) => Uint8Array, later: Compress): number {
  const key = `${name} ${createHash("sha256").update(bytes).digest("hex")}`;
  const known = sizes.get(key);
  if (known !== undefined) return known;
  if (list) {
    list.set(key, () => later(bytes));
    return 0;
  }
  return now(bytes).length;
}

export function brotliSize(bytes: Bytes, quality: number): number {
  const options = { params: { [constants.BROTLI_PARAM_QUALITY]: quality } };
  return sizeOf(
    `brotli ${quality}`,
    bytes,
    (b) => brotliCompressSync(b, options),
    (b) => promisify(brotliCompress)(b, options),
  );
}

export function gzipSize(bytes: Bytes, level: number): number {
  const options = { level };
  return sizeOf(
    `gzip ${level}`,
    bytes,
    (b) => gzipSync(b, options),
    (b) => promisify(gzip)(b, options),
  );
}

/**
 * The result of `judge`, which is run twice. The first run only lists the pieces it asks for, and its result, made with
 * sizes of 0, is thrown away; the second has every size. A piece only the second run asks for is compressed there and
 * then, so no size is ever missing. A piece that cannot be compressed rejects.
 */
export async function measuredTogether<T>(judge: () => T): Promise<T> {
  const pieces = new Map<string, () => Promise<Uint8Array>>();
  list = pieces;
  try {
    judge();
  } finally {
    list = undefined;
  }
  // One piece at a time for each core: started all at once, thousands of compressions hold gigabytes between them.
  const waiting = [...pieces];
  const compressInTurn = async () => {
    for (let piece = waiting.pop(); piece; piece = waiting.pop()) {
      const [key, compress] = piece;
      sizes.set(key, (await compress()).length);
    }
  };
  await Promise.all(Array.from({ length: availableParallelism() }, compressInTurn));
  return judge();
}
