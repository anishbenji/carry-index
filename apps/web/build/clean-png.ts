import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { crc32, deflateSync, inflateSync } from "node:zlib";
import { scanBundle } from "../../../packages/deploy/src/canary.ts";

const EMAIL_PROGRAM = resolve(import.meta.dirname, "../../../packages/checks/src/email-scan.sh");

/** Tried in this order, so the same picture always gets the same bytes. */
const LEVELS = [9, 8, 7, 6, 5, 4, 3, 2, 1];

/**
 * The rules `bytes` break: the deploy gate's scan, through its own entry point, and CI's email rule, which reads every
 * file a pull request adds and catches a few shapes the gate does not. CI's program reads a Git index.
 */
async function broken(bytes: Uint8Array): Promise<string[]> {
  const folder = mkdtempSync(join(tmpdir(), "cj-sharing-scan-"));
  const run = (command: string, args: string[]) =>
    spawnSync(command, args, { cwd: folder, encoding: "utf8", env: { PATH: process.env.PATH, EVENT_NAME: "local" } });
  try {
    writeFileSync(join(folder, "picture.png"), bytes);
    const rules = (await scanBundle(folder)).map(({ rule }) => rule as string);
    for (const args of [
      ["init", "-q"],
      ["add", "picture.png"],
    ])
      if (run("git", args).status !== 0) throw new Error(`git ${args[0]} failed in the scan folder`);
    const { status, stderr } = run("bash", [EMAIL_PROGRAM, "ci"]);
    // The program also exits 1 when one of its own commands fails, so only its report counts as a hit.
    if (status !== 0 && !(status === 1 && stderr.includes("email address in the content of")))
      throw new Error(`CI's email scan failed (exit ${status}): ${stderr}`);
    return [...new Set(status ? [...rules, "email"] : rules)];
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
 * compressed again until the scans pass; a picture that passes keeps its bytes. Any other rule, or a hit in the
 * pixel data itself, is not chance and throws.
 */
export async function cleanPng(png: Uint8Array): Promise<Uint8Array> {
  const rules = await broken(png);
  if (!rules.length) return png;
  if (rules.some((rule) => rule !== "email")) throw new Error(`the picture fails the scan (${rules.join(", ")})`);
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
  const packed = Buffer.concat(pixels);
  const { buffer: raw, engine } = inflateSync(packed, { info: true }) as unknown as {
    buffer: Buffer;
    engine: { bytesWritten: number };
  };
  // Inflating skips whatever follows the pixels, so the scan below would miss it.
  if (engine.bytesWritten !== packed.length) throw new Error("the picture holds data after its pixels");
  const inPixels = await broken(raw);
  if (inPixels.length) throw new Error(`the picture's pixel data fails the scan (${inPixels.join(", ")})`);
  for (const level of LEVELS) {
    const again = Buffer.concat([...before, chunk("IDAT", deflateSync(raw, { level })), ...after]);
    if (!(await broken(again)).length) return again;
  }
  throw new Error("the picture fails the email scan at every compression level");
}

/** Writes new pictures only once every one of them passes, so a picture that fails the scan stops them all. */
export async function writePictures(folder: string, pictures: readonly { name: string; png: Uint8Array }[]) {
  const clean: { name: string; png: Uint8Array }[] = [];
  for (const { name, png } of pictures) clean.push({ name, png: await cleanPng(png) });
  for (const { name, png } of clean) writeFileSync(join(folder, name), png, { flag: "wx" });
}
