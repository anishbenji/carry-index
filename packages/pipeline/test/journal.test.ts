import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { postFrom, readJournal } from "../src/journal.ts";

const FILE = "content/journal/example-post.md";
const post = (front: string, text = "The text.\n") => `---\n${front}\n---\n${text}`;
const FRONT = "title: An example\ndate: 2026-01-02\ndescription: A synthetic post.";

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function repoWith(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "cj-journal-"));
  made.push(root);
  mkdirSync(join(root, "content/journal"), { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(root, "content/journal", name), text);
  return root;
}

describe("postFrom", () => {
  it("reads the fields, the slug from the file name, and the text at its own line numbers", () => {
    expect(postFrom(FILE, post(FRONT))).toEqual({
      slug: "example-post",
      title: "An example",
      date: "2026-01-02",
      description: "A synthetic post.",
      body: "\n\n\n\n\nThe text.\n",
    });
  });

  it.each([
    ["no front matter", "The text.\n", "no front matter"],
    ["a missing date", post("title: A\ndescription: B"), "date"],
    ["a day that does not exist", post(FRONT.replace("01-02", "02-30")), "date"],
    ["a misspelt field", post(`${FRONT}\nauthor: Someone`), FILE],
    ["no text", post(FRONT, "\n"), "body"],
  ])("refuses %s, naming the file", (_, source, problem) => {
    expect(() => postFrom(FILE, source)).toThrow(FILE);
    expect(() => postFrom(FILE, source)).toThrow(problem);
  });
});

describe("readJournal", () => {
  it("gives the newest post first and leaves the README out", () => {
    const root = repoWith({
      "README.md": "# How to\n",
      "older.md": post(FRONT),
      "newer.md": post(FRONT.replace("2026", "2027")),
    });
    expect(readJournal(root).posts.map(({ slug }) => slug)).toEqual(["newer", "older"]);
  });

  it("refuses a file that is not <slug>.md, which would otherwise never be published", () => {
    expect(() => readJournal(repoWith({ "My Post.md": post(FRONT) }))).toThrow("is not <slug>.md");
  });
});
