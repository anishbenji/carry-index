import type { Stats } from "node:fs";
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readdirSync,
  readlinkSync,
  readSync,
  realpathSync,
} from "node:fs";
import { dirname, join, sep } from "node:path";

/*
 * The one guarded reader for repository input (35 r9, P1): everything the site build and the catalogue pipeline read
 * from `data/`, `content/` and `drawings/` goes through `inputReader`. A file is read only when it is a regular file
 * inside the approved folder, with no link anywhere in its path below the repository root (the root itself may sit
 * under a linked system folder, as the temp folder does on macOS), and never more than `MAX_INPUT_BYTES` are read.
 * The file opened must have exactly one link (a hard link could bring in a private file from anywhere on the volume)
 * and still be the file that was checked, at the same real path (35 r12, P1, as `walk.ts` reads a walked file). No
 * Zod and no workspace imports, so the site build may import it.
 */

/** The most any one input file may hold; the largest today is under 240 kB. Drawings use the same cap. */
export const MAX_INPUT_BYTES = 1_000_000;

export type RepoInputCode = "path" | "link" | "missing" | "not-file" | "too-large" | "encoding" | "outside";

/**
 * A refused read. Its message names only the repository-relative path and the reason, never an absolute path or any
 * of the file's text, so it is safe to print in a public log.
 */
export class RepoInputError extends Error {
  override readonly name = "RepoInputError";
  constructor(
    readonly code: RepoInputCode,
    readonly path: string,
    readonly reason: string,
  ) {
    super(`${path}: ${reason}`);
  }
}

type ReadFn = (fd: number, buffer: Uint8Array, offset: number, length: number) => number;

export interface InputReader {
  /** The approved folder, relative to the repository root ("" for the root itself). */
  readonly folder: string;
  /** Every file read so far, joined to the root as given (no link lies below it), for the build graph. */
  readonly files: readonly string[];
  /** Total raw bytes read across all successful `read()` calls so far, before UTF-8 BOM stripping (35 Sol r5, P3). */
  readonly bytesRead: number;
  /** A file's text, by its path inside the approved folder (a normalised relative path with `/`). */
  read(path: string, maxBytes?: number): string;
  /** The files and folders directly in a folder inside the approved folder ("" for the folder itself), by name. */
  list(path: string): Array<{ name: string; kind: "file" | "dir" }>;
}

const errnoOf = (error: unknown): string | undefined => (error as NodeJS.ErrnoException | undefined)?.code;

/** Whether a `/`-separated relative path is plain: no NUL, backslash, leading `/`, or empty, `.` or `..` segment. */
const plainPath = (path: string): boolean =>
  !path.includes("\0") &&
  !path.includes("\\") &&
  !path.startsWith("/") &&
  path.split("/").every((part) => part !== "" && part !== "." && part !== "..");

/** The path an open descriptor names, where the platform can say (`/proc` on Linux); undefined elsewhere. */
function descriptorPath(fd: number): string | undefined {
  try {
    return readlinkSync(`/proc/self/fd/${fd}`);
  } catch {
    return undefined;
  }
}

/**
 * A reader for the folder `folder` (relative, `/`-separated, "" for the root) of the repository at `root`. A folder
 * that is not a plain path inside the root throws at once (35 r12, P2). The options are for tests: `read` replaces the
 * read call, `beforeOpen` runs between the check and the open, and `descriptorPath` replaces the platform's answer.
 */
export function inputReader(
  root: string,
  folder: string,
  options: {
    read?: ReadFn;
    beforeOpen?: (full: string) => void;
    descriptorPath?: (fd: number) => string | undefined;
  } = {},
): InputReader {
  const readBytes: ReadFn =
    options.read ?? ((fd, buffer, offset, length) => readSync(fd, buffer, offset, length, null));
  const pathOf = options.descriptorPath ?? descriptorPath;
  const files: string[] = [];
  let bytesRead = 0;
  // A message prints a path segment only when it is a plain file name; any other by its length (35 r10).
  const plain = (part: string) =>
    /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(part) ? part : `(a name of ${part.length} characters)`;
  const shown = (path: string) => {
    const full = folder === "" ? path : path === "" ? folder : `${folder}/${path}`;
    return full.split("/").map(plain).join("/");
  };
  if (folder !== "" && !plainPath(folder)) {
    throw new RepoInputError(
      "path",
      folder.split("/").map(plain).join("/"),
      "it is not a plain folder inside the root",
    );
  }
  const realRoot = realpathSync(root);
  const base = folder === "" ? realRoot : join(realRoot, folder);
  if (base !== realRoot && !base.startsWith(`${realRoot}${sep}`)) {
    throw new RepoInputError("path", shown(""), "it is not a plain folder inside the root");
  }

  /** Checks a path inside the folder, and that nothing from the root down to it is a link. */
  const checked = (
    path: string,
    allowEmpty: boolean,
  ): { full: string; parts: string[]; stat: Stats | undefined; real: string } => {
    const parts = path === "" ? [] : path.split("/");
    const bad = path === "" ? !allowEmpty : !plainPath(path);
    if (bad) throw new RepoInputError("path", shown(path) || "(empty)", "it is not a plain path inside the folder");
    const all = [...(folder === "" ? [] : folder.split("/")), ...parts];
    let at = root;
    let stat: Stats | undefined;
    for (const part of all) {
      at = join(at, part);
      try {
        stat = lstatSync(at);
      } catch (error) {
        if (errnoOf(error) === "ENOENT") throw new RepoInputError("missing", shown(path), "there is no such file");
        throw new RepoInputError("not-file", shown(path), "it cannot be read");
      }
      if (stat.isSymbolicLink()) throw new RepoInputError("link", shown(path), "it is a link");
    }
    const real = realpathSync(at);
    if (real !== base && !real.startsWith(`${base}${sep}`)) {
      throw new RepoInputError("outside", shown(path), "it resolves outside its folder");
    }
    return { full: at, parts, stat, real };
  };

  return {
    folder,
    files,
    get bytesRead() {
      return bytesRead;
    },
    read(path, maxBytes = MAX_INPUT_BYTES) {
      const { full, stat, real } = checked(path, false);
      options.beforeOpen?.(full);
      let fd: number;
      try {
        fd = openSync(full, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      } catch (error) {
        if (errnoOf(error) === "ELOOP") throw new RepoInputError("link", shown(path), "it is a link");
        throw new RepoInputError("not-file", shown(path), "it cannot be read");
      }
      try {
        const now = fstatSync(fd);
        if (!now.isFile()) throw new RepoInputError("not-file", shown(path), "it is not a regular file");
        if (now.nlink !== 1) throw new RepoInputError("link", shown(path), "it has more than one link");
        // The open file must be the one checked, at the real path checked: by device and inode, by the descriptor
        // where the platform can say, and by its folder still resolving to the checked folder.
        const changed = () => new RepoInputError("link", shown(path), "it changed before it was read");
        if (now.dev !== stat?.dev || now.ino !== stat.ino) throw changed();
        const viaFd = pathOf(fd);
        if (viaFd !== undefined && viaFd !== real) throw changed();
        let parent: string;
        try {
          parent = realpathSync(dirname(full));
        } catch {
          throw changed();
        }
        if (parent !== dirname(real)) throw changed();
        const buffer = new Uint8Array(maxBytes + 1);
        let filled = 0;
        while (filled < buffer.length) {
          const n = readBytes(fd, buffer, filled, buffer.length - filled);
          if (n <= 0) break;
          filled += n;
        }
        if (filled > maxBytes) {
          throw new RepoInputError(
            "too-large",
            shown(path),
            `it is larger than ${maxBytes.toLocaleString("en")} bytes`,
          );
        }
        let text: string;
        try {
          text = new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, filled));
        } catch {
          throw new RepoInputError("encoding", shown(path), "it is not UTF-8 text");
        }
        files.push(full);
        bytesRead += filled;
        return text;
      } finally {
        closeSync(fd);
      }
    },
    list(path) {
      const { full } = checked(path, true);
      const entries = readdirSync(full, { withFileTypes: true });
      const out: Array<{ name: string; kind: "file" | "dir" }> = [];
      for (const entry of entries) {
        const at = path === "" ? entry.name : `${path}/${entry.name}`;
        if (entry.isSymbolicLink()) throw new RepoInputError("link", shown(at), "it is a link");
        if (entry.isDirectory()) out.push({ name: entry.name, kind: "dir" });
        else if (entry.isFile()) out.push({ name: entry.name, kind: "file" });
      }
      return out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    },
  };
}
