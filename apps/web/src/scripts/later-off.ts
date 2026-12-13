import type * as on from "./later-on.ts";

/**
 * Whether these filters serve a list whose last cards come from data. Not here: the script of a short list is built
 * without any of it. For `large-list.ts` the build takes `later-on.ts` in this file's place (`build/static-site.ts`).
 */
export const LARGE: boolean = false;

const absent = (): never => {
  throw new Error("a short list has no later cards");
};
export const laterCards: typeof on.laterCards = absent;
export const waitingView: typeof on.waitingView = absent;
