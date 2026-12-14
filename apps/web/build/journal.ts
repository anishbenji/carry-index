import { spawnSync } from "node:child_process";
import type { JournalPost } from "@cj/schema";
import { JOURNAL_FILE, postFile, postPath } from "../src/content-routes.ts";
import { parseMarkdown } from "../src/markdown.ts";
import type { Post } from "../src/notes.tsx";
import { blockInlines, inlines } from "./notes.ts";
import type { PageSpec } from "./site.ts";

export interface LoadedJournal {
  /** Newest first, as the command gives them. */
  posts: Post[];
  files: string[];
}

/** One post with its text parsed. Throws, naming the file, on anything the fabric notes' Markdown or a post refuses. */
export function postOf({ slug, title, date, description, body }: JournalPost): Post {
  const where = `content/journal/${slug}.md`;
  let blocks: Post["blocks"];
  try {
    blocks = parseMarkdown(body);
  } catch (error) {
    throw new Error(`${where}: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (blocks.some((block) => block.kind === "heading" && block.level === 1))
    throw new Error(`${where}: the title is the page's one # heading`);
  if (blocks.some((block) => block.kind === "figures")) throw new Error(`${where}: a post has no figures`);
  for (const content of blocks.flatMap(blockInlines))
    for (const inline of inlines(content))
      if (inline.kind === "refs") throw new Error(`${where}: a post has no numbered sources`);
  return { path: postPath(slug), file: postFile(slug), title, date, description, blocks };
}

/** Runs the pipeline's `command` (`packages/pipeline/src/cli/journal.ts`), which checks every post under `repo`. */
export function loadJournal(command: string, repo: string): LoadedJournal {
  const run = spawnSync("bun", [command, repo], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
    maxBuffer: 100_000_000,
  });
  if (run.status !== 0) throw new Error("the journal posts could not be read (see above)");
  const { posts, files } = JSON.parse(run.stdout) as { posts: JournalPost[]; files: string[] };
  return { posts: posts.map(postOf), files };
}

/** The list and a page for each post; nothing while there is no post. */
export function journalPages(posts: readonly Post[]): PageSpec[] {
  if (posts.length === 0) return [];
  return [
    {
      file: JOURNAL_FILE,
      title: "Journal · Carry Journal",
      description: "Notes on the bags and kit I use every day and when I travel.",
      page: { kind: "content", content: { kind: "journal", posts } },
    },
    ...posts.map(
      (post): PageSpec => ({
        file: post.file,
        title: `${post.title} · Carry Journal`,
        description: post.description,
        page: { kind: "content", content: { kind: "post", post } },
      }),
    ),
  ];
}
