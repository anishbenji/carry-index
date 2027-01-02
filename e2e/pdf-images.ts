import { inflateSync } from "node:zlib";

/** A black square BMP. Pictures served at different sizes can be told apart in a PDF, which keeps no file names. */
export function squareImage(side: number): Buffer {
  const row = Math.ceil((side * 3) / 4) * 4;
  const file = Buffer.alloc(54 + row * side);
  file.write("BM");
  file.writeUInt32LE(file.length, 2);
  file.writeUInt32LE(54, 10);
  file.writeUInt32LE(40, 14);
  file.writeInt32LE(side, 18);
  file.writeInt32LE(side, 22);
  file.writeUInt16LE(1, 26);
  file.writeUInt16LE(24, 28);
  return file;
}

type Matrix = [number, number, number, number, number, number];
export type PrintedImage = { page: number; width: number; left: number; right: number; bottom: number; top: number };

const objectsOf = (pdf: Buffer) =>
  new Map(
    [...pdf.toString("latin1").matchAll(/(?:^|\n)(\d+) 0 obj\n([\s\S]*?)\nendobj/g)].map((m) => [m[1], m[2] ?? ""]),
  );
const pagesOf = (objects: ReturnType<typeof objectsOf>) =>
  [...objects.values()].filter((object) => /^<<\/Type \/Page\n/.test(object));

/** The paths a Chromium PDF links to, from its first page to its last and down each page. */
export function printedLinks(pdf: Buffer): string[] {
  const objects = objectsOf(pdf);
  return pagesOf(objects).flatMap((page) =>
    [...(/\/Annots \[([^\]]*)\]/.exec(page)?.[1] ?? "").matchAll(/(\d+) 0 R/g)]
      .flatMap(([, id]) => {
        const link = objects.get(id) ?? "";
        const uri = /\/URI \(([^)]*)\)/.exec(link)?.[1];
        const top = Number(/\/Rect \[\S+ \S+ \S+ (\S+)\]/.exec(link)?.[1]);
        return uri?.startsWith("http://127.0.0.1") ? [{ path: uri.replace(/^http:\/\/[^/]+/, ""), top }] : [];
      })
      .sort((a, b) => b.top - a.top)
      .map(({ path }) => path),
  );
}

/** The images each page of a Chromium PDF draws, with the pixel width of the file and its box on the page in points. */
export function printedImages(pdf: Buffer): PrintedImage[] {
  const objects = objectsOf(pdf);
  const content = (object = "") => {
    const start = object.indexOf("stream\n") + "stream\n".length;
    const stream = object.slice(start, object.lastIndexOf("\nendstream"));
    // Chromium leaves short streams, such as a blank page's, uncompressed.
    return object.includes("/Filter /FlateDecode")
      ? inflateSync(Buffer.from(stream, "latin1")).toString("latin1")
      : stream;
  };
  const images: PrintedImage[] = [];
  const draw = (stream: string, page: number, start: Matrix) => {
    let at = start;
    const saved: Matrix[] = [];
    for (const line of stream.split("\n")) {
      const words = line.split(" ");
      const operator = words.at(-1);
      if (operator === "q") saved.push(at);
      else if (operator === "Q") at = saved.pop() ?? start;
      else if (operator === "cm") {
        const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = words.map(Number);
        const [A, B, C, D, E, F] = at;
        at = [a * A + b * C, a * B + b * D, c * A + d * C, c * B + d * D, e * A + f * C + E, e * B + f * D + F];
      } else if (operator === "Do") {
        const object = objects.get(words[0]?.slice("/X".length)) ?? "";
        if (object.includes("/Subtype /Form")) draw(content(object), page, at);
        const width = object.includes("/Subtype /Image") && /\/Width (\d+)/.exec(object)?.[1];
        if (!width) continue;
        const [A, B, C, D, E, F] = at;
        const [xs, ys] = [
          [E, E + A + C],
          [F, F + B + D],
        ];
        images.push({
          page,
          width: Number(width),
          left: Math.min(...xs),
          right: Math.max(...xs),
          bottom: Math.min(...ys),
          top: Math.max(...ys),
        });
      }
    }
  };
  pagesOf(objects).forEach((page, index) => {
    draw(content(objects.get(/\/Contents (\d+)/.exec(page)?.[1])), index + 1, [1, 0, 0, 1, 0, 0]);
  });
  return images;
}
