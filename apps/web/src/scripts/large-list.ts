/**
 * `/backpacks`'s script in place of `bags.ts` when some of its cards come from data: the build gives the
 * filters `later-on.ts` here.
 */
import { BACKPACKS_PATH, UHMWPE_PATH } from "../routes.ts";
import { initDirectory } from "./directory-dom.ts";
import { NUMBERED } from "./numbered-only.ts";

// A shared second page belongs to the single scrolling list with scripts on. Replace the entry so Back
// never sends the reader round again, and prefer an old bag link over the first bag now on that page.
const first = NUMBERED ? null : document.querySelector(".cards[start] > .card");
if (first) {
  const path = location.pathname.startsWith(`${UHMWPE_PATH}/`) ? UHMWPE_PATH : BACKPACKS_PATH;
  location.replace(path + location.search + (location.hash || `#${first.id}`));
} else initDirectory(document);
