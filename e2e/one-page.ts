/**
 * A second copy of the site for tests of a backpack list that fits on one page, with its cards, chart and comparison
 * table together: the same code, data and seal, with exactly CARDS_IN_HTML backpacks in UHMWPE however many are
 * published (`one-page-site.ts` builds and serves it). Tests of the published lists use the ordinary site.
 */
export const ONE_PAGE_PORT = 8819;
export const ONE_PAGE_SITE = `http://127.0.0.1:${ONE_PAGE_PORT}`;
export const ONE_PAGE_LIST = `${ONE_PAGE_SITE}/backpacks/uhmwpe`;
