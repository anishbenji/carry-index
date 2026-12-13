/**
 * `/backpacks`'s script in place of `bags.ts` when some of its cards come from data: the build gives the
 * filters `later-on.ts` here.
 */
import { initDirectory } from "./directory-dom.ts";

if (typeof document !== "undefined") initDirectory(document);
