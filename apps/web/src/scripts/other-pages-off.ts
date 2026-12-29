import type * as on from "./other-pages-on.ts";

/**
 * Whether these filters serve `/bags` in numbered pages. For `numbered-bags.ts` the build takes `other-pages-on.ts` in
 * this file's place (`build/static-site.ts`), so no other list's script has any of it.
 */
export const PAGED: boolean = false;
export const otherPages: typeof on.otherPages = () => {
  throw new Error("this list has no other pages");
};
