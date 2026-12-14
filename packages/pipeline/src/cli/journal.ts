import { RepoInputError } from "../../../deploy/src/repo-read.ts";
import { InputError } from "../input-errors.ts";
import { readJournal } from "../journal.ts";

/**
 * `bun packages/pipeline/src/cli/journal.ts <repository root>`: prints the checked journal posts and the files read as
 * JSON, for the public site build (apps/web imports types only). A bad post exits 1 with one line that names the file
 * and the field, never the text: this runs in public CI logs.
 */
try {
  console.log(JSON.stringify(readJournal(process.argv[2] ?? "")));
} catch (error) {
  const safe = error instanceof InputError || error instanceof RepoInputError;
  console.error(`journal: ${safe ? error.message : `failed (${error instanceof Error ? error.name : typeof error})`}`);
  process.exitCode = 1;
}
