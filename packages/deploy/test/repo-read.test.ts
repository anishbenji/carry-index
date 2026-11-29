// The guarded reader for repository input (35 r9, P1): regular files only, no link anywhere below the repository
// root, nothing outside the approved folder, and never more than the cap read.
import {
  linkSync,
  mkdirSync,
  mkdtempSync,
  readSync,
  renameSync,
  rmSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { inputReader, MAX_INPUT_BYTES, RepoInputError } from "../src/repo-read.ts";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** A repository in the system temp folder (under /var, itself a link to /private/var on macOS). */
function repo(files: Record<string, string> = {}): string {
  const root = mkdtempSync(join(tmpdir(), "cj-repo-read-"));
  roots.push(root);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

const codeOf = (run: () => unknown): string => {
  try {
    run();
  } catch (error) {
    return error instanceof RepoInputError ? `${error.code}: ${error.message}` : `other: ${String(error)}`;
  }
  return "no error";
};

describe("inputReader", () => {
  it("reads a regular file inside the approved folder and records its real path", () => {
    const root = repo({ "data/sources.yaml": "a: 1\n", "data/bags/x/y.yaml": "b: 2\n" });
    const data = inputReader(root, "data");
    expect(data.read("sources.yaml")).toBe("a: 1\n");
    expect(data.read("bags/x/y.yaml")).toBe("b: 2\n");
    expect(data.files).toHaveLength(2);
    expect(data.files.every((file) => file.endsWith(".yaml") && !file.includes(".."))).toBe(true);
  });

  it("works when the repository itself sits under a linked system folder", () => {
    // tmpdir() on macOS is under /var, a link to /private/var: only links below the root count.
    const root = repo({ "data/a.yaml": "x\n" });
    expect(inputReader(root, "data").read("a.yaml")).toBe("x\n");
  });

  it("refuses a linked file, even one that points inside the approved folder", () => {
    const root = repo({ "data/real.yaml": "x\n" });
    symlinkSync(join(root, "data/real.yaml"), join(root, "data/sources.yaml"));
    expect(codeOf(() => inputReader(root, "data").read("sources.yaml"))).toBe("link: data/sources.yaml: it is a link");
  });

  it("refuses a link anywhere in the path below the root: a linked folder, or the approved folder itself", () => {
    const outside = repo({ "private/bags/x/y.yaml": "secret: 1\n" });
    const root = repo({ "data/sources.yaml": "x\n" });
    symlinkSync(join(outside, "private/bags"), join(root, "data/bags"));
    expect(codeOf(() => inputReader(root, "data").read("bags/x/y.yaml"))).toBe(
      "link: data/bags/x/y.yaml: it is a link",
    );
    const linkedRoot = repo({ "real-data/a.yaml": "x\n" });
    symlinkSync(join(linkedRoot, "real-data"), join(linkedRoot, "data"));
    expect(codeOf(() => inputReader(linkedRoot, "data").read("a.yaml"))).toBe("link: data/a.yaml: it is a link");
  });

  it("refuses a path that leaves the approved folder, is absolute or is not normalised", () => {
    const root = repo({ "data/a.yaml": "x\n", "secret.yaml": "s\n" });
    const data = inputReader(root, "data");
    for (const path of ["../secret.yaml", "/etc/hosts", "bags/../a.yaml", "./a.yaml", "", "a.yaml\0"]) {
      expect(
        codeOf(() => data.read(path)),
        JSON.stringify(path),
      ).toMatch(/^path: /);
    }
  });

  it("refuses a folder, a missing file and a file that is not UTF-8", () => {
    const root = repo({ "data/a.yaml": "x\n" });
    mkdirSync(join(root, "data/folder.yaml"));
    writeFileSync(join(root, "data/latin1.yaml"), Buffer.from([0x61, 0xe9, 0x0a]));
    const data = inputReader(root, "data");
    expect(codeOf(() => data.read("folder.yaml"))).toBe("not-file: data/folder.yaml: it is not a regular file");
    expect(codeOf(() => data.read("gone.yaml"))).toBe("missing: data/gone.yaml: there is no such file");
    expect(codeOf(() => data.read("latin1.yaml"))).toBe("encoding: data/latin1.yaml: it is not UTF-8 text");
  });

  it("refuses a 64 MB file after reading at most the cap and one byte", () => {
    const root = repo({ "data/big.yaml": "" });
    truncateSync(join(root, "data/big.yaml"), 64 * 1024 * 1024);
    let read = 0;
    const counting = (fd: number, buffer: Uint8Array, offset: number, length: number) => {
      const n = readSync(fd, buffer, offset, length, null);
      read += n;
      return n;
    };
    const data = inputReader(root, "data", { read: counting });
    expect(codeOf(() => data.read("big.yaml"))).toBe("too-large: data/big.yaml: it is larger than 1,000,000 bytes");
    expect(read).toBeLessThanOrEqual(MAX_INPUT_BYTES + 1);
  });

  it("lists a folder's files and folders, and refuses a link among them", () => {
    const root = repo({ "data/bags/a/one.yaml": "x\n", "data/bags/b/two.yaml": "y\n", "data/bags/readme.txt": "z" });
    const data = inputReader(root, "data");
    expect(data.list("bags")).toEqual([
      { name: "a", kind: "dir" },
      { name: "b", kind: "dir" },
      { name: "readme.txt", kind: "file" },
    ]);
    symlinkSync(join(root, "data/bags/a"), join(root, "data/bags/c"));
    expect(codeOf(() => data.list("bags"))).toBe("link: data/bags/c: it is a link");
  });

  it("names only the repository path in its messages, never the absolute path or the file's text", () => {
    const root = repo({ "data/a.yaml": "private-text\n" });
    mkdirSync(join(root, "data/f.yaml"));
    const message = codeOf(() => inputReader(root, "data").read("f.yaml"));
    expect(message).not.toContain(root);
    expect(message).not.toContain("private-text");
  });
});

describe("inputReader's messages print only plain file names (35 r10, P3)", () => {
  it("shows a path segment that is not a plain file name by its length", () => {
    const root = repo({ "data/bags/x/real.yaml": "x\n" });
    symlinkSync(join(root, "data/bags/x/real.yaml"), join(root, "data/bags/x/CJ-CANARY private name.yaml"));
    const message = codeOf(() => inputReader(root, "data").list("bags/x"));
    expect(message).toBe("link: data/bags/x/(a name of 27 characters): it is a link");
    expect(message).not.toContain("CJ-CANARY");
  });

  it("names a plain path as it is", () => {
    const root = repo({ "data/a.yaml": "x\n" });
    expect(codeOf(() => inputReader(root, "data").read("gone-file_2.yaml"))).toBe(
      "missing: data/gone-file_2.yaml: there is no such file",
    );
  });
});

describe("inputReader refuses a hard link (35 r12, P1)", () => {
  it("refuses a file with a second link, even one made from a private file outside the approved folder", () => {
    const root = repo({ "private/secret.yaml": "secret: 1\n", "data/a.yaml": "x\n" });
    linkSync(join(root, "private/secret.yaml"), join(root, "data/sources.yaml"));
    const data = inputReader(root, "data");
    expect(codeOf(() => data.read("sources.yaml"))).toBe("link: data/sources.yaml: it has more than one link");
    expect(data.files).toHaveLength(0);
  });

  it("still reads a file with one link", () => {
    const root = repo({ "data/a.yaml": "x\n" });
    expect(inputReader(root, "data").read("a.yaml")).toBe("x\n");
  });
});

describe("inputReader checks its folder (35 r12, P2)", () => {
  it("refuses a folder that leaves the root, is absolute or is not a plain path", () => {
    const root = repo({ "data/a.yaml": "x\n", "private/b.yaml": "s\n" });
    for (const folder of ["../private", "/etc", "a/../b", "./data", "data/", "data//bags", "data\\bags", "da\0ta"]) {
      expect(
        codeOf(() => inputReader(root, folder)),
        JSON.stringify(folder),
      ).toMatch(/^path: /);
    }
  });

  it("accepts the root itself and a nested folder", () => {
    const root = repo({ "data/bags/a.yaml": "x\n" });
    expect(inputReader(root, "").read("data/bags/a.yaml")).toBe("x\n");
    expect(inputReader(root, "data/bags").read("a.yaml")).toBe("x\n");
  });
});

describe("inputReader refuses a file swapped between the check and the open (35 r12, P3)", () => {
  const CHANGED = "link: data/sources.yaml: it changed before it was read";

  it("refuses a different regular file renamed over the checked one", () => {
    const root = repo({ "data/sources.yaml": "checked: 1\n", "data/other.yaml": "swapped: 1\n" });
    const data = inputReader(root, "data", {
      beforeOpen: (full) => renameSync(join(full, "../other.yaml"), full),
    });
    expect(codeOf(() => data.read("sources.yaml"))).toBe(CHANGED);
    expect(data.files).toHaveLength(0);
  });

  it("refuses a descriptor that names another path than the one checked", () => {
    const root = repo({ "data/sources.yaml": "checked: 1\n" });
    const data = inputReader(root, "data", { descriptorPath: () => join(root, "data/other.yaml") });
    expect(codeOf(() => data.read("sources.yaml"))).toBe(CHANGED);
    expect(data.files).toHaveLength(0);
  });

  it("refuses the same file reached through a folder that became a link", () => {
    // The inode still matches, and the platform says nothing of the descriptor: only the folder check catches it.
    const root = repo({ "data/bags/sources.yaml": "checked: 1\n" });
    const data = inputReader(root, "data", {
      descriptorPath: () => undefined,
      beforeOpen: () => {
        renameSync(join(root, "data/bags"), join(root, "data/moved"));
        symlinkSync(join(root, "data/moved"), join(root, "data/bags"));
      },
    });
    expect(codeOf(() => data.read("bags/sources.yaml"))).toBe(
      "link: data/bags/sources.yaml: it changed before it was read",
    );
    expect(data.files).toHaveLength(0);
  });
});
