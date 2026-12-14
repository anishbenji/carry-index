import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Each journal post's address, from the files in `content/journal`, so the tests cover the journal from its first post. */
export const POSTS = readdirSync(fileURLToPath(new URL("../content/journal/", import.meta.url)))
  .filter((name) => name.endsWith(".md") && name !== "README.md")
  .map((name) => `/journal/${name.slice(0, -".md".length)}`)
  .sort();

/** The menu's links after the wordmark. */
export const MENU = ["Bags", "Learn", ...(POSTS.length > 0 ? ["Journal"] : []), "About"];
