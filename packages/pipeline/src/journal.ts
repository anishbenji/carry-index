import type { JournalPost } from "@cj/schema";
import { journalPostSchema } from "@cj/schema";
import { inputReader } from "../../deploy/src/repo-read.ts";
import { InputError, readYaml, zodProblems } from "./input-errors.ts";

const FOLDER = "content/journal";
const FRONT_MATTER = /^---\n([\s\S]*?)\n---\n/;

/** One post from its file. Throws an `InputError` naming the file and the field, never the text. */
export function postFrom(file: string, source: string): JournalPost {
  const text = source.replace(/\r\n?/g, "\n");
  const front = FRONT_MATTER.exec(text);
  if (!front) throw new InputError(`${file}: no front matter between two --- lines at the top`);
  const fields = readYaml(file, front[1] ?? "");
  if (typeof fields !== "object" || fields === null || Array.isArray(fields)) {
    throw new InputError(`${file}: the front matter is not a list of fields`);
  }
  if ("slug" in fields || "body" in fields) {
    throw new InputError(`${file}: the file name gives the slug, and the text follows the front matter`);
  }
  const parsed = journalPostSchema.safeParse({
    ...fields,
    slug: file.slice(file.lastIndexOf("/") + 1, -".md".length),
    // Blank lines stand in for the front matter, so a problem in the text is reported at its line in the file.
    body: front[0].replace(/[^\n]/g, "") + text.slice(front[0].length),
  });
  if (!parsed.success) throw new InputError(`${file}: ${zodProblems(parsed.error, journalPostSchema)}`);
  return parsed.data;
}

/** Every post in `content/journal`, newest first (by slug on the same day), and the files read. */
export function readJournal(root: string): { posts: JournalPost[]; files: string[] } {
  const reader = inputReader(root, FOLDER);
  const posts = reader
    .list("")
    .filter(({ name }) => !name.startsWith(".") && name !== "README.md")
    .map(({ name }) => {
      if (!/^[a-z0-9-]+\.md$/.test(name)) {
        throw new InputError(`${FOLDER}: a name of ${name.length} characters is not <slug>.md`);
      }
      return postFrom(`${FOLDER}/${name}`, reader.read(name));
    });
  posts.sort((a, b) => (a.date === b.date ? (a.slug < b.slug ? -1 : 1) : a.date > b.date ? -1 : 1));
  return { posts, files: [...reader.files] };
}
